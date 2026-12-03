import React, { useState, useRef, useEffect } from 'react';
import { 
  View, 
  Text, 
  StyleSheet, 
  TouchableOpacity, 
  Image, 
  ActivityIndicator,
  Alert,
  SafeAreaView,
  StatusBar,
  Dimensions,
  ScrollView,
} from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import { MaterialIcons, Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { 
  Button, 
  Card, 
  Title, 
  Paragraph, 
  Surface,
  useTheme,
  IconButton,
  Chip,
  TextInput,
  ActivityIndicator as PaperActivityIndicator
} from 'react-native-paper';
import { LinearGradient } from 'expo-linear-gradient';
import * as Animatable from 'react-native-animatable';
import { ConsistentHeader } from '../components/ui';
import { aiServices } from '../utils/aiServices';
import { useAuth } from '../context/AuthContext';
import { submitAiReport } from '../utils/reports';
// Road validation now uses the AI server

const { width: screenWidth, height: screenHeight } = Dimensions.get('window');

const manualPriorities = { LOW: 3, MEDIUM: 5, HIGH: 8 };

const CameraScreen = ({ navigation }) => {
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
  const [hasLocationPermission, setHasLocationPermission] = useState(null);
  const theme = useTheme();
  const { fieldWorker } = useAuth();
  const [capturedImage, setCapturedImage] = useState(null);
  const [location, setLocation] = useState(null);
  const [locationAddress, setLocationAddress] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [cameraFacing, setCameraFacing] = useState('back');
  const [fetchingLocation, setFetchingLocation] = useState(false);
  
  // AI Analysis states
  const [aiAnalysis, setAiAnalysis] = useState(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisError, setAnalysisError] = useState(null);
  const [showAnnotatedImage, setShowAnnotatedImage] = useState(false);
  const [manualDamageType, setManualDamageType] = useState('');
  const [manualSeverity, setManualSeverity] = useState(null);
  
  // Road classification states
  const [roadValidation, setRoadValidation] = useState(null);
  const [isValidatingRoad, setIsValidatingRoad] = useState(false);
  
  const cameraRef = useRef(null);
  const permissionsRequested = useRef(false);

  const toggleCameraFacing = () => {
    setCameraFacing(
      cameraFacing === 'back'
        ? 'front'
        : 'back'
    );
  };

  useEffect(() => {
    if (!cameraPermission || permissionsRequested.current) return;
    permissionsRequested.current = true;

    const requestPermissions = async () => {
      try {
        if (!cameraPermission.granted && cameraPermission.canAskAgain) {
          await requestCameraPermission();
        }
        const { granted } = await Location.requestForegroundPermissionsAsync();
        setHasLocationPermission(granted);
        if (granted) {
          await getCurrentLocation(true);
        } else {
          Alert.alert('Permission required', 'Enable location to tag and submit your reports.');
        }
      } catch (error) {
        setHasLocationPermission(false);
        console.error('Error requesting permissions:', error);
      }
    };

    requestPermissions();
  }, [cameraPermission, requestCameraPermission]);

  const getCurrentLocation = async (permissionGranted = hasLocationPermission) => {
    if (permissionGranted) {
      try {
        setFetchingLocation(true);
        
        // First, try to get high accuracy location with timeout
        let position;
        try {
          position = await Promise.race([
            Location.getCurrentPositionAsync({
              accuracy: Location.Accuracy.BestForNavigation,
              timeInterval: 5000,
              distanceInterval: 1,
            }),
            new Promise((_, reject) => 
              setTimeout(() => reject(new Error('High accuracy timeout')), 8000)
            )
          ]);
        } catch (highAccuracyError) {
          console.log('High accuracy failed, trying balanced accuracy:', highAccuracyError.message);
          // Fallback to balanced accuracy if high accuracy fails or times out
          position = await Location.getCurrentPositionAsync({
            accuracy: Location.Accuracy.Balanced,
            timeInterval: 3000,
          });
        }
        
        setLocation(position);
        
        // Get detailed address from coordinates with multiple attempts
        await getDetailedAddress(position.coords.latitude, position.coords.longitude);
        
        setFetchingLocation(false);
      } catch (error) {
        console.error('Error getting location:', error);
        Alert.alert(
          'Location Error',
          'Could not get your current location. You can still submit the report.',
          [{ text: 'OK' }]
        );
        setFetchingLocation(false);
      }
    }
  };

  const getDetailedAddress = async (latitude, longitude) => {
    try {
      // Get multiple address responses for better accuracy
      const [primaryAddress, fallbackAddress] = await Promise.allSettled([
        Location.reverseGeocodeAsync({
          latitude,
          longitude
        }),
        // Try with slightly offset coordinates for better results
        Location.reverseGeocodeAsync({
          latitude: latitude + 0.00001,
          longitude: longitude + 0.00001
        })
      ]);

      let bestAddress = null;
      
      // Use primary address if available
      if (primaryAddress.status === 'fulfilled' && primaryAddress.value?.length > 0) {
        bestAddress = primaryAddress.value[0];
      } 
      // Fallback to secondary address
      else if (fallbackAddress.status === 'fulfilled' && fallbackAddress.value?.length > 0) {
        bestAddress = fallbackAddress.value[0];
      }

      if (bestAddress) {
        // Format detailed address with all available components
        const addressComponents = [];
        
        // Door number and street
        if (bestAddress.streetNumber) {
          addressComponents.push(bestAddress.streetNumber);
        }
        if (bestAddress.street) {
          addressComponents.push(bestAddress.street);
        }
        
        // Area and locality
        if (bestAddress.district) {
          addressComponents.push(bestAddress.district);
        }
        if (bestAddress.subregion) {
          addressComponents.push(bestAddress.subregion);
        }
        
        // City and region
        if (bestAddress.city) {
          addressComponents.push(bestAddress.city);
        }
        if (bestAddress.region) {
          addressComponents.push(bestAddress.region);
        }
        
        // Postal code
        if (bestAddress.postalCode) {
          addressComponents.push(bestAddress.postalCode);
        }
        
        // Country
        if (bestAddress.country) {
          addressComponents.push(bestAddress.country);
        }

        const formattedAddress = addressComponents
          .filter(Boolean)
          .filter((component, index, arr) => arr.indexOf(component) === index) // Remove duplicates
          .join(', ');
          
        setLocationAddress(formattedAddress || 'Address not available');
        
        // Store detailed location info for submission
        setLocation(prev => ({
          ...prev,
          addressDetails: {
            streetNumber: bestAddress.streetNumber,
            street: bestAddress.street,
            district: bestAddress.district,
            subregion: bestAddress.subregion,
            city: bestAddress.city,
            region: bestAddress.region,
            postalCode: bestAddress.postalCode,
            country: bestAddress.country,
            formattedAddress: formattedAddress
          }
        }));
      } else {
        setLocationAddress('Detailed address not available');
      }
      
    } catch (error) {
      console.error('Error getting detailed address:', error);
      setLocationAddress('Address lookup failed');
    }
  };

  const performDamageAnalysis = async (imageUri, locationDetails) => {
    try {
      setIsAnalyzing(true);
      setIsValidatingRoad(true);
      setAnalysisError(null);
      setAiAnalysis(null);
      setRoadValidation(null);

      console.log('Analyzing road image with backend:', imageUri);
      
      // Single call to POST {backend}/fieldworker/damage/analyze
      const serverResult = await aiServices.analyzeRoadDamage(imageUri);
      
      setIsValidatingRoad(false);

      const isRoad = serverResult.isRoad;
      const roadValidationData = {
        isValid: isRoad,
        roadProbability: serverResult.roadProbability,
        damageDetected: serverResult.damageDetected,
        suggestion: serverResult.damageSuggestion,
        reportPhoto: isRoad && !serverResult.damageDetected ? serverResult.annotated_image : null,
        message: isRoad
          ? serverResult.damageDetected
            ? 'Road surface detected'
            : 'Road detected. YOLO found no boxes above its confidence cutoff. You can still submit this photo with your own assessment.'
          : 'The road classifier did not recognize this photo as a road. It can miss clear close-ups. Try a wider photo that includes the damage and more of the surrounding road.',
      };
      setRoadValidation(roadValidationData);
      const suggestion = serverResult.damageSuggestion;
      if (isRoad && !serverResult.damageDetected && suggestion) {
        setManualDamageType(suggestion.damageType);
        setManualSeverity(suggestion.severity);
      }

      if (!isRoad || !serverResult.damageDetected) return;

      // Format location string for summary
      let formattedAddress = 'Unspecified road location';
      if (locationDetails?.formattedAddress && 
          locationDetails.formattedAddress !== 'Unknown location' &&
          locationDetails.formattedAddress !== 'Address not available' &&
          locationDetails.formattedAddress !== 'Address pending...') {
        formattedAddress = locationDetails.formattedAddress;
      } else if (locationAddress && 
                locationAddress !== 'Unknown location' && 
                locationAddress !== 'Address not available') {
        formattedAddress = locationAddress;
      } else if (location?.addressDetails?.city) {
        formattedAddress = [
          location.addressDetails.city,
          location.addressDetails.region,
          location.addressDetails.country
        ].filter(Boolean).join(', ');
      }

      // Extract damage details from server response (no local class->type mapping)
      const damageType = serverResult.primary.damageType;
      const severity = serverResult.severity;
      const priority = serverResult.priority;
      const damageClass = serverResult.primary.class;
      const annotatedImage = serverResult.annotated_image || null;

      // Generate summary
      const defaultSummary = `${damageType} detected at ${formattedAddress}. This damage has a ${String(severity).toLowerCase()} severity level that requires attention.`;
      let summaryText = defaultSummary;

      try {
        const summaryPromise = aiServices.generateDamageSummary({
          location: formattedAddress,
          damageType,
          severity,
          priority
        });

        const summaryResult = await Promise.race([
          summaryPromise,
          new Promise((resolve) => setTimeout(() => {
            console.log('Summary generation timed out, using default');
            resolve({ summary: defaultSummary, success: true });
          }, 10000))
        ]);

        summaryText = summaryResult.summary || defaultSummary;
      } catch (sumErr) {
        console.warn('Error generating summary, using default:', sumErr);
      }

      const analysisObj = {
        classification: {
          damageClass,
          damageType,
          severity,
          priority,
          annotatedImage
        },
        summary: summaryText,
        detections: serverResult.detections || [],
        success: true
      };

      setAiAnalysis(analysisObj);
      setShowAnnotatedImage(!!annotatedImage);
      console.log('AI Analysis completed:', {
        damageType,
        severity,
        priority,
        hasAnnotatedImage: !!annotatedImage
      });

    } catch (error) {
      console.error('Damage analysis failed:', error);
      setAnalysisError(error.message || 'Damage analysis failed');
    } finally {
      setIsAnalyzing(false);
      setIsValidatingRoad(false);
    }
  };

  const takePicture = async () => {
    if (!cameraRef.current) {
      Alert.alert('Error', 'Camera is not ready. Please wait or restart the app.');
      return;
    }

    try {
      // Start location fetching immediately when user takes picture
      if (hasLocationPermission && (!location || !locationAddress)) {
        try {
          await getCurrentLocation();
        } catch (err) {
          console.log('Location fetch error:', err);
        }
      }
      
      const photo = await cameraRef.current.takePictureAsync({
        quality: 0.8,
        skipProcessing: false,
        exif: true,
      });

      if (photo && photo.uri) {
        setCapturedImage(photo);
        
        const locationData = location?.addressDetails || {
          formattedAddress: locationAddress || 'Address being determined...',
          coordinates: location?.coords ? 
            [location.coords.longitude, location.coords.latitude] : undefined
        };
        performDamageAnalysis(photo.uri, locationData);
      } else {
        throw new Error('Invalid photo data');
      }
    } catch (error) {
      console.error('Error taking picture:', error);

      Alert.alert(
        'Camera Error',
        'Failed to capture image with camera. Would you like to select an image from your gallery instead?',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Select from Gallery', onPress: pickImage }
        ]
      );
    }
  };

  const pickImage = async () => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: false,
        quality: 1,
      });

      if (!result.canceled && result.assets && result.assets[0]) {
        setCapturedImage(result.assets[0]);
        
        if (hasLocationPermission && (!location || !locationAddress)) {
          try {
            await getCurrentLocation();
          } catch (err) {
            console.log('Location fetch error:', err);
          }
        }

        const locationData = location?.addressDetails || {
          formattedAddress: locationAddress || 'Address being determined...',
          coordinates: location?.coords ? 
            [location.coords.longitude, location.coords.latitude] : undefined
        };
        performDamageAnalysis(result.assets[0].uri, locationData);
      }
    } catch (error) {
      console.error('Error picking image:', error);
      Alert.alert('Error', 'Failed to select image from gallery');
    }
  };

  const retakePicture = () => {
    // Clear image and analysis data
    setManualDamageType('');
    setManualSeverity(null);
    setCapturedImage(null);
    setAiAnalysis(null);
    setIsAnalyzing(false);
    setAnalysisError(null);
    setShowAnnotatedImage(false);
    
    // Clear road validation data
    setRoadValidation(null);
    setIsValidatingRoad(false);
    
    // Optionally clear location - only if user wants fresh location
    // Could keep location data for faster re-submission
    if (fetchingLocation) {
      // If a location fetch is in progress, cancel it by resetting state
      setFetchingLocation(false);
      setLocation(null);
      setLocationAddress(null);
    }
  };

  const canAssessManually = roadValidation?.isValid && !roadValidation.damageDetected;
  const manualReportReady = canAssessManually && manualDamageType.trim() && manualSeverity;

  const submitReport = async () => {
    if (isSubmitting || isAnalyzing || (!aiAnalysis && !manualReportReady) || !location || !fieldWorker) return;

    setIsSubmitting(true);
    try {
      const { damageClass, damageType, severity, priority, annotatedImage } = aiAnalysis?.classification || {
        damageClass: 'MANUAL',
        damageType: manualDamageType.trim(),
        severity: manualSeverity,
        priority: manualPriorities[manualSeverity],
        annotatedImage: roadValidation.reportPhoto,
      };
      const report = await submitAiReport({
        predictionClass: damageClass,
        damageType,
        severity,
        priority,
        annotatedImageBase64: annotatedImage,
        location: {
          ...(location.coords && {
            coordinates: [location.coords.longitude, location.coords.latitude],
          }),
          address: location.addressDetails?.formattedAddress || locationAddress,
        },
        yoloResults: { detections: aiAnalysis?.detections || [] },
      });
      if (!report?._id && !report?.id) throw new Error('The server did not confirm the report.');

      Alert.alert('Report submitted', 'The damage report is available for admin review.', [{
        text: 'OK',
        onPress: () => {
          retakePicture();
          navigation.navigate('Reports');
        },
      }]);
    } catch (error) {
      Alert.alert('Report submission failed', error.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!cameraPermission || hasLocationPermission === null) {
    return (
      <SafeAreaView style={[styles.container, styles.centered, { backgroundColor: theme.colors.background }]}>
        <StatusBar barStyle="dark-content" backgroundColor={theme.colors.background} />
        <PaperActivityIndicator size="large" color={theme.colors.primary} />
        <Text style={[styles.loadingText, { color: theme.colors.textSecondary }]}>
          Requesting permissions...
        </Text>
      </SafeAreaView>
    );
  }

  if (!cameraPermission.granted && !capturedImage) {
    return (
      <SafeAreaView style={[styles.container, styles.centered, { backgroundColor: theme.colors.background }]}>
        <StatusBar barStyle="dark-content" backgroundColor={theme.colors.background} />
        <Surface style={[styles.permissionCard, { backgroundColor: theme.colors.surface }]} elevation={4}>
          <MaterialCommunityIcons 
            name="camera-off" 
            size={64} 
            color={theme.colors.outline} 
            style={styles.permissionIcon}
          />
          <Title style={[styles.permissionTitle, { color: theme.colors.text }]}>
            Camera Access
          </Title>
          <Paragraph style={[styles.noPermissionText, { color: theme.colors.textSecondary }]}>
            Enable camera access to take a photo, or select an existing image.
          </Paragraph>
          <Button
            mode="contained"
            onPress={pickImage}
            style={[styles.permissionButton, { backgroundColor: theme.colors.primary }]}
            contentStyle={styles.buttonContent}
          >
            Select from Gallery
          </Button>
        </Surface>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: capturedImage ? theme.colors.background : '#000' }]} edges={capturedImage ? ['top'] : []}>
      <StatusBar barStyle={capturedImage ? "light-content" : "light-content"} backgroundColor={capturedImage ? theme.colors.primary : "#000"} />
      
      {capturedImage ? (
        <View style={[styles.capturedContainer, { backgroundColor: theme.colors.background }]}>
          {/* Header */}
          <ConsistentHeader
            title="Review & Submit"
            useGradient={true}
            elevated={true}
            centered={true}
            back={{
              visible: true,
              onPress: () => navigation.goBack()
            }}
          />

          <ScrollView 
            style={styles.contentContainer}
            contentContainerStyle={styles.scrollContentContainer}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            <Animatable.View animation="fadeInUp" delay={200}>
              <Surface style={[styles.imageCard, { backgroundColor: theme.colors.surface }]} elevation={4}>
                {aiAnalysis?.classification?.annotatedImage && (
                  <View style={styles.imageToggleContainer}>
                    <Button
                      mode="contained"
                      compact
                      onPress={() => setShowAnnotatedImage(!showAnnotatedImage)}
                      style={styles.imageToggleButton}
                      icon={showAnnotatedImage ? "image-outline" : "image-edit"}
                    >
                      {showAnnotatedImage ? 'Show original' : 'Show boxes'}
                    </Button>
                  </View>
                )}
                {isAnalyzing && (
                  <View style={styles.imageAnalyzingOverlay}>
                    <PaperActivityIndicator size={40} color={theme.colors.primary} />
                    <Text style={styles.imageAnalyzingText}>Analyzing damage...</Text>
                  </View>
                )}
                <Image
                  source={{ 
                    uri: showAnnotatedImage && aiAnalysis?.classification?.annotatedImage 
                         ? `data:image/jpeg;base64,${aiAnalysis.classification.annotatedImage}`
                         : capturedImage.uri 
                  }}
                  style={styles.capturedImage}
                  resizeMode="contain"
                  onError={(error) => {
                    console.error('Image loading error:', error.nativeEvent?.error || 'Unknown image error');
                    // Detect base64 issues that could break rendering
                    const hasInvalidBase64 = showAnnotatedImage && 
                      (!aiAnalysis?.classification?.annotatedImage || 
                       aiAnalysis.classification.annotatedImage.length < 100);
                       
                    // If annotated image fails to load, fall back to original
                    if (showAnnotatedImage) {
                      setShowAnnotatedImage(false);
                      Alert.alert(
                        'Image Display Issue',
                        hasInvalidBase64 
                          ? 'The AI detection image data is incomplete or invalid. Showing original image instead.'
                          : 'Could not load AI detection overlay. Showing original image instead.'
                      );
                    }
                  }}
                />
              </Surface>
            </Animatable.View>

            <Animatable.View animation="fadeInUp" delay={400}>
              {fetchingLocation ? (
                <Surface style={[styles.locationCard, { backgroundColor: theme.colors.surface }]} elevation={2}>
                  <View style={styles.locationContent}>
                    <PaperActivityIndicator size="small" color={theme.colors.primary} />
                    <Text style={[styles.locationText, { color: theme.colors.text }]}>
                      Getting precise location...
                    </Text>
                  </View>
                </Surface>
              ) : location ? (
                <Surface style={[styles.locationCard, { backgroundColor: theme.colors.surface }]} elevation={2}>
                  <View style={styles.locationHeader}>
                    <View style={styles.locationContent}>
                      <MaterialCommunityIcons name="map-marker" size={20} color={theme.colors.success} />
                      <Text style={[styles.locationText, { color: theme.colors.text }]}>
                        {locationAddress || 'Address not available'}
                      </Text>
                    </View>
                    <IconButton
                      icon="refresh"
                      size={20}
                      iconColor={theme.colors.primary}
                      onPress={() => getCurrentLocation()}
                      disabled={fetchingLocation}
                    />
                  </View>
                  {location.addressDetails && (
                    <View style={styles.coordinatesContainer}>
                      <Text style={[styles.coordinatesText, { color: theme.colors.outline }]}>
                        {`${location.coords.latitude.toFixed(6)}, ${location.coords.longitude.toFixed(6)}`}
                      </Text>
                      <Chip 
                        icon="crosshairs-gps" 
                        textStyle={{ fontSize: 12 }}
                        style={{ backgroundColor: theme.colors.primaryContainer }}
                      >
                        Accuracy: ±{Math.round(location.coords.accuracy)}m
                      </Chip>
                    </View>
                  )}
                </Surface>
              ) : (
                <Surface style={[styles.locationCard, { backgroundColor: theme.colors.surface }]} elevation={2}>
                  <View style={styles.locationHeader}>
                    <View style={styles.locationContent}>
                      <MaterialCommunityIcons name="alert-circle" size={20} color={theme.colors.error} />
                      <Text style={[styles.locationText, { color: theme.colors.text }]}>
                        Failed to get location
                      </Text>
                    </View>
                    <IconButton
                      icon="refresh"
                      size={20}
                      iconColor={theme.colors.primary}
                      onPress={() => getCurrentLocation()}
                      disabled={fetchingLocation}
                    />
                  </View>
                </Surface>
              )}
            </Animatable.View>

            {/* Road Validation Section */}
            <Animatable.View animation="fadeInUp" delay={450}>
              {isValidatingRoad ? (
                <Surface style={[styles.roadValidationCard, { backgroundColor: theme.colors.surface }]} elevation={2}>
                  <View style={styles.roadValidationHeader}>
                    <MaterialCommunityIcons name="road" size={24} color={theme.colors.primary} />
                    <Text style={[styles.roadValidationTitle, { color: theme.colors.text }]}>
                      Road Detection
                    </Text>
                  </View>
                  <View style={styles.roadValidationContent}>
                    <PaperActivityIndicator size="small" color={theme.colors.primary} />
                    <Text style={[styles.roadValidationText, { color: theme.colors.text }]}>
                      Checking if image contains a road...
                    </Text>
                  </View>
                </Surface>
              ) : roadValidation ? (
                <Surface style={[styles.roadValidationCard, { backgroundColor: theme.colors.surface }]} elevation={2}>
                  <View style={styles.roadValidationHeader}>
                    <MaterialCommunityIcons 
                      name={roadValidation.isValid ? "road" : "road-variant"} 
                      size={24} 
                      color={roadValidation.isValid ? theme.colors.success : theme.colors.warning} 
                    />
                    <Text style={[styles.roadValidationTitle, { color: theme.colors.text }]}>
                      Road Detection
                    </Text>
                    <Chip 
                      icon={roadValidation.isValid ? "check-circle" : "alert-circle"}
                      style={{ 
                        backgroundColor: roadValidation.isValid 
                          ? theme.colors.tertiaryContainer 
                          : theme.colors.errorContainer 
                      }}
                      textStyle={{ fontSize: 10 }}
                    >
                      {(roadValidation.roadProbability * 100).toFixed(0)}% road probability
                    </Chip>
                  </View>
                  
                  <Text style={[styles.roadValidationMessage, { 
                    color: roadValidation.isValid ? theme.colors.text : theme.colors.error 
                  }]}>
                    {roadValidation.message}
                  </Text>
                  
                  {!roadValidation.isValid && (
                    <Button
                      mode="outlined"
                      onPress={() => performDamageAnalysis(capturedImage.uri, null)}
                      style={{ marginTop: 8 }}
                      compact
                      icon="refresh"
                    >
                      Re-analyze
                    </Button>
                  )}
                </Surface>
              ) : null}
            </Animatable.View>

            {/* AI Analysis Section */}
            <Animatable.View animation="fadeInUp" delay={500}>
              {isAnalyzing ? (
                <Surface style={[styles.aiAnalysisCard, { backgroundColor: theme.colors.surface }]} elevation={2}>
                  <View style={styles.aiAnalysisHeader}>
                    <MaterialCommunityIcons name="brain" size={24} color={theme.colors.primary} />
                    <Text style={[styles.aiAnalysisTitle, { color: theme.colors.text }]}>
                      AI Analysis
                    </Text>
                  </View>
                  <View style={styles.aiAnalysisContent}>
                    <PaperActivityIndicator size="small" color={theme.colors.primary} />
                    <Text style={[styles.aiAnalysisText, { color: theme.colors.text }]}>
                      Analyzing damage...
                    </Text>
                  </View>
                </Surface>
              ) : aiAnalysis ? (
                <Surface style={[styles.aiAnalysisCard, { backgroundColor: theme.colors.surface }]} elevation={2}>
                  <View style={styles.aiAnalysisHeader}>
                    <MaterialCommunityIcons name="brain" size={24} color={theme.colors.success} />
                    <Text style={[styles.aiAnalysisTitle, { color: theme.colors.text }]}>
                      AI Analysis Complete
                    </Text>
                  </View>
                  
                  <View style={styles.aiResultsContainer}>
                    <View style={styles.damageChipsContainer}>
                      <Chip 
                        icon="road-variant" 
                        style={{ backgroundColor: theme.colors.primaryContainer }}
                        textStyle={{ fontSize: 12 }}
                      >
                        {aiAnalysis.classification.damageType}
                      </Chip>
                      <Chip 
                        icon="alert-circle" 
                        style={{ 
                          backgroundColor: aiAnalysis.classification.severity === 'HIGH' 
                            ? theme.colors.errorContainer 
                            : aiAnalysis.classification.severity === 'MEDIUM'
                            ? theme.colors.onSurfaceVariant + '20'
                            : theme.colors.tertiaryContainer 
                        }}
                        textStyle={{ fontSize: 12 }}
                      >
                        {aiAnalysis.classification.severity} estimated severity
                      </Chip>
                    </View>
                    
                    <Text style={[styles.aiSummaryText, { color: theme.colors.text }]}>
                      {aiAnalysis.detections.map((detection) =>
                      `${detection.damageType} (${Math.round(detection.confidence * 100)}%)`
                    ).join(' · ')}
                    {'\n'}
                    {aiAnalysis.summary}
                    </Text>
                  </View>
                </Surface>
              ) : canAssessManually ? (
                <Surface style={[styles.aiAnalysisCard, { backgroundColor: theme.colors.surface }]} elevation={2}>
                  <View style={styles.aiAnalysisHeader}>
                    <Text style={[styles.aiAnalysisTitle, { color: theme.colors.text }]}>
                      Manual damage assessment
                    </Text>
                  </View>
                  <View style={styles.aiResultsContainer}>
                    {roadValidation.suggestion && (
                      <Text style={[styles.aiSummaryText, { color: theme.colors.text }]}>
                        Possible {roadValidation.suggestion.damageType} ({Math.round(roadValidation.suggestion.confidence * 100)}% detector confidence), estimated {roadValidation.suggestion.severity.toLowerCase()} severity. Review or edit before submitting.
                      </Text>
                    )}
                    <TextInput
                      mode="outlined"
                      label="Damage type"
                      placeholder="Pothole, crack, or other visible damage"
                      value={manualDamageType}
                      onChangeText={setManualDamageType}
                      maxLength={80}
                    />
                    <Text style={[styles.aiSummaryText, { color: theme.colors.text }]}>Your severity estimate</Text>
                    <View style={styles.damageChipsContainer}>
                      {Object.keys(manualPriorities).map(severity => (
                        <Chip
                          key={severity}
                          selected={manualSeverity === severity}
                          onPress={() => setManualSeverity(severity)}
                        >
                          {severity}
                        </Chip>
                      ))}
                    </View>
                  </View>
                </Surface>
              ) : analysisError ? (
                <Surface style={[styles.aiAnalysisCard, { backgroundColor: theme.colors.surface }]} elevation={2}>
                  <View style={styles.aiAnalysisHeader}>
                    <MaterialCommunityIcons name="brain" size={24} color={theme.colors.error} />
                    <Text style={[styles.aiAnalysisTitle, { color: theme.colors.text }]}>
                      AI Analysis Failed
                    </Text>
                  </View>
                  <View style={styles.aiAnalysisContent}>
                    <Text style={[styles.aiAnalysisText, { color: theme.colors.error }]}>
                      {analysisError}
                    </Text>
                    <Button
                      mode="outlined"
                      onPress={() => {
                        const locationData = location?.addressDetails || {
                          formattedAddress: locationAddress || 'Address being determined...',
                          coordinates: location?.coords ? 
                            [location.coords.longitude, location.coords.latitude] : undefined
                        };
                        performDamageAnalysis(capturedImage.uri, locationData);
                      }}
                      style={{ marginTop: 8 }}
                      compact
                    >
                      Retry Analysis
                    </Button>
                  </View>
                </Surface>
              ) : null}
            </Animatable.View>

            <Animatable.View animation="fadeInUp" delay={600}>
              <View style={styles.buttonRow}>
                <Button
                  mode="outlined"
                  onPress={retakePicture}
                  style={[styles.retakeButton, { borderColor: theme.colors.primary }]}
                  textColor={theme.colors.primary}
                  disabled={isSubmitting || isAnalyzing}
                  icon="camera-retake"
                  contentStyle={styles.buttonContent}
                >
                  Retake
                </Button>

                <Button
                  mode="contained"
                  onPress={submitReport}
                  style={[styles.submitButton, { backgroundColor: theme.colors.primary }]}
                  loading={isSubmitting}
                  disabled={isSubmitting || fetchingLocation || !location || isAnalyzing || (!aiAnalysis && !manualReportReady)}
                  icon="send"
                  contentStyle={styles.buttonContent}
                >
                  {isValidatingRoad ? 'Validating...' : isAnalyzing ? 'Analyzing...' : canAssessManually ? 'Confirm & Submit' : 'Submit Report'}
                </Button>
              </View>
            </Animatable.View>
          </ScrollView>
        </View>
      ) : (
        <View style={styles.cameraContainer}>
          <CameraView
            ref={cameraRef}
            style={styles.camera}
            facing={cameraFacing}
            ratio="16:9"
          >
            {/* Instructions overlay */}
            <LinearGradient
              colors={['rgba(0,0,0,0.6)', 'transparent']}
              style={styles.instructions}
            >
              <Surface style={[styles.instructionSurface, { backgroundColor: theme.colors.surface + 'E6' }]} elevation={2}>
                <MaterialCommunityIcons name="camera" size={20} color={theme.colors.primary} />
                <Text style={[styles.instructionText, { color: theme.colors.text }]}>
                  Take a clear photo - AI will analyze the damage automatically
                </Text>
              </Surface>
            </LinearGradient>
            
            {/* Camera controls */}
            <View style={styles.cameraControls}>
              <TouchableOpacity
                style={[styles.flipButton, { backgroundColor: theme.colors.surface + 'CC' }]}
                onPress={toggleCameraFacing}
              >
                <MaterialCommunityIcons name="camera-flip" size={28} color={theme.colors.primary} />
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.captureButton, { borderColor: theme.colors.surface }]}
                onPress={takePicture}
              >
                <View style={[styles.captureButtonInner, { backgroundColor: theme.colors.surface }]} />
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.galleryButton, { backgroundColor: theme.colors.surface + 'CC' }]}
                onPress={pickImage}
              >
                <MaterialCommunityIcons name="image" size={28} color={theme.colors.primary} />
              </TouchableOpacity>
            </View>
          </CameraView>
        </View>
      )}
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  centered: {
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  loadingText: {
    marginTop: 16,
    fontSize: 16,
  },
  permissionCard: {
    padding: 24,
    borderRadius: 12,
    width: '90%',
    alignItems: 'center',
  },
  permissionIcon: {
    marginBottom: 16,
  },
  permissionTitle: {
    marginBottom: 12,
    fontSize: 20,
    fontWeight: 'bold',
    textAlign: 'center',
  },
  noPermissionText: {
    textAlign: 'center',
    marginBottom: 20,
    lineHeight: 20,
  },
  permissionButton: {
    borderRadius: 12,
  },
  buttonContent: {
    paddingVertical: 8,
  },
  capturedContainer: {
    flex: 1,
  },
  capturedHeader: {
    paddingTop: StatusBar.currentHeight || 44,
    paddingBottom: 16,
    elevation: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 3.84,
  },
  headerContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    flex: 1,
    textAlign: 'center',
    marginHorizontal: 16,
  },
  contentContainer: {
    flex: 1,
  },
  scrollContentContainer: {
    padding: 16,
    paddingBottom: 32,
  },
  imageCard: {
    borderRadius: 12,
    overflow: 'hidden',
    marginBottom: 16,
    position: 'relative',
  },
  capturedImage: {
    width: '100%',
    height: 300,
    borderRadius: 12,
  },
  imageToggleContainer: {
    position: 'absolute',
    top: 10,
    right: 10,
    zIndex: 10,
  },
  imageToggleButton: {
    borderRadius: 8,
    opacity: 0.85,
  },
  imageAnalyzingOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.5)',
    zIndex: 5,
    justifyContent: 'center',
    alignItems: 'center',
  },
  imageAnalyzingText: {
    color: 'white',
    marginTop: 10,
    fontWeight: '600',
    textShadowColor: 'rgba(0,0,0,0.75)',
    textShadowOffset: { width: 1, height: 1 },
    textShadowRadius: 3,
  },
  locationCard: {
    marginBottom: 20,
    borderRadius: 12,
    padding: 16,
  },
  locationHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  locationContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
  },
  locationText: {
    fontSize: 14,
    flex: 1,
  },
  coordinatesContainer: {
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  coordinatesText: {
    fontSize: 12,
    fontFamily: 'monospace',
  },
  aiAnalysisCard: {
    marginBottom: 20,
    borderRadius: 12,
    padding: 16,
  },
  aiAnalysisHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 12,
  },
  aiAnalysisTitle: {
    fontSize: 16,
    fontWeight: '600',
  },
  aiAnalysisContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  aiAnalysisText: {
    fontSize: 14,
    flex: 1,
  },
  aiResultsContainer: {
    gap: 12,
  },
  damageChipsContainer: {
    flexDirection: 'row',
    gap: 8,
    flexWrap: 'wrap',
  },
  aiSummaryText: {
    fontSize: 14,
    lineHeight: 20,
    fontStyle: 'italic',
  },
  roadValidationCard: {
    marginBottom: 16,
    borderRadius: 12,
    padding: 16,
  },
  roadValidationHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 8,
  },
  roadValidationTitle: {
    fontSize: 16,
    fontWeight: '600',
    flex: 1,
  },
  roadValidationContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  roadValidationText: {
    fontSize: 14,
    flex: 1,
  },
  roadValidationMessage: {
    fontSize: 14,
    lineHeight: 18,
    marginBottom: 4,
  },
  buttonRow: {
    flexDirection: 'row',
    gap: 12,
  },
  retakeButton: {
    flex: 1,
    borderRadius: 12,
  },
  submitButton: {
    flex: 2,
    borderRadius: 12,
  },
  cameraContainer: {
    flex: 1,
  },
  camera: {
    flex: 1,
  },
  instructions: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 120,
    justifyContent: 'center',
    alignItems: 'center',
    paddingTop: 60,
  },
  instructionSurface: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    gap: 8,
  },
  instructionText: {
    fontSize: 14,
    fontWeight: '500',
  },
  cameraControls: {
    position: 'absolute',
    bottom: 40,
    left: 0,
    right: 0,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 40,
  },
  flipButton: {
    width: 56,
    height: 56,
    borderRadius: 28,
    justifyContent: 'center',
    alignItems: 'center',
    elevation: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 3.84,
  },
  captureButton: {
    width: 80,
    height: 80,
    borderRadius: 40,
    borderWidth: 4,
    justifyContent: 'center',
    alignItems: 'center',
  },
  captureButtonInner: {
    width: 60,
    height: 60,
    borderRadius: 30,
  },
  galleryButton: {
    width: 56,
    height: 56,
    borderRadius: 28,
    justifyContent: 'center',
    alignItems: 'center',
    elevation: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 3.84,
  },
});

export default CameraScreen;

