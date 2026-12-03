"""
Route handlers for AI Models Server
"""
import traceback
import io
import base64
from PIL import Image, ImageOps, UnidentifiedImageError
import time
from flask import request, jsonify
import platform
import sys
import binascii

from ..models.model_manager import model_manager
from ..utils.response_utils import (
    create_success_response, 
    create_error_response, 
    create_fallback_response,
    handle_preflight_request,
    add_cors_headers
)
from ..utils.validation_utils import (
    validate_request_json,
    validate_image_data,
    validate_summary_request,
    validate_confidence_threshold
)
from ..core.config import API_VERSION, ENABLE_VIT
from ..utils.damage_assessment import assess_damage


def handle_predict_endpoint():
    """Handle ViT prediction endpoint"""
    if request.method == "OPTIONS":
        return handle_preflight_request()
    
    print("📸 Prediction endpoint called")
    if not ENABLE_VIT:
        return create_error_response("ViT model is disabled (ENABLE_VIT=false). Prediction service unavailable.", 503)
    
    try:
        # Validate request
        is_valid, error_msg = validate_request_json(request)
        if not is_valid:
            return create_error_response(error_msg)
        
        data = request.get_json()
        is_valid, error_msg, image_string = validate_image_data(data)
        if not is_valid:
            return create_error_response(error_msg)
        
        print(f"📊 Image data received, length: {len(image_string)}")
        
        # Always try to use the actual model
        predict_func = model_manager.get_model('vit')
        if not model_manager.is_model_available('vit'):
            return create_error_response("ViT model unavailable", 503)

        # Use actual model for prediction
        print("🔍 Using ViT model for prediction")
        predict_func = model_manager.get_model('vit')
        result = predict_func(image_string)
        
        if result.get("fallback", False) or "error" in result:
            return create_error_response(result.get("error", "Prediction failed"), 500)
        
        response_data = {
            "prediction": result["prediction"],
            "confidence": result["confidence"],
            "annotated_image": result.get("annotated_image"),
            "bbox": result["bbox"],
            "all_predictions": result.get("all_predictions", {}),
            "message": "Prediction successful"
        }
        
        return add_cors_headers(create_success_response(response_data))
        
    except Exception as e:
        print(f"❌ Error in prediction endpoint: {e}")
        traceback.print_exc()
        return create_error_response(f"Server error processing image: {str(e)}", 500)


def handle_summary_endpoint():
    """Handle summary generation endpoint"""
    if request.method == "OPTIONS":
        return handle_preflight_request()
    
    print("📝 Summary generation endpoint called")
    start_time = time.time()
    
    try:
        # Validate request
        is_valid, error_msg = validate_request_json(request)
        if not is_valid:
            return create_error_response(error_msg)
        
        data = request.get_json()
        is_valid, error_msg = validate_summary_request(data)
        if not is_valid:
            return create_error_response(error_msg)
        
        # Extract parameters
        location = data.get('location')
        damage_type = data.get('damageType')
        severity = data.get('severity')
        priority = data.get('priority')
        
        print(f"🏗️  Generating summary for {location}, {damage_type}, {severity}, priority {priority}")
        
        # Try Gemini first (10s timeout)
        summary = None
        used_gemini = False
        try:
            from ..utils.gemini_utils import call_gemini_summary
            summary = call_gemini_summary(location, damage_type, severity, priority, timeout=10)
            if summary:
                used_gemini = True
                print("✅ Summary generated via Gemini API")
        except Exception as gemini_err:
            print(f"⚠️ Gemini call failed, falling back to template: {gemini_err}")
            
        # Fallback to existing template if Gemini didn't return a summary
        if not summary:
            from ..utils.gemini_utils import generate_road_damage_summary_from_params
            summary = generate_road_damage_summary_from_params(location, damage_type, severity, priority)
            print("ℹ️ Generated summary using existing template fallback")
            
        response_data = {
            "summary": summary,
            "formatted_summary": summary,
            "summary_type": "gemini" if used_gemini else "template",
            "message": "Professional summary generated successfully"
        }
        
        elapsed = time.time() - start_time
        print(f"⏱️ Summary generation completed in {elapsed:.2f} seconds ({'Gemini' if used_gemini else 'Fallback Template'})")
        return add_cors_headers(create_success_response(response_data))

    except Exception as e:
        elapsed_time = time.time() - start_time
        print(f"❌ Error in summary generation endpoint after {elapsed_time:.2f} seconds: {e}")
        traceback.print_exc()
        
        # Fallback summary on exception
        try:
            location = request.get_json().get('location', 'unknown location')
            damage_type = request.get_json().get('damageType', 'unknown damage')
            severity = request.get_json().get('severity', 'medium')
            priority = request.get_json().get('priority', 'medium')
            from ..utils.gemini_utils import generate_road_damage_summary_from_params
            fallback_summary = generate_road_damage_summary_from_params(location, damage_type, severity, priority)
            
            response_data = {
                "summary": fallback_summary,
                "message": "Fallback summary generated due to error",
                "success": True
            }
            return add_cors_headers(create_fallback_response(response_data))
        except Exception:
            return create_error_response(str(e), 500)


def read_image():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        raise ValueError("Send JSON with a base64 image")
    encoded = data.get("image")
    if not isinstance(encoded, str) or not encoded:
        raise ValueError("An image is required")
    if encoded.startswith("data:"):
        _, _, encoded = encoded.partition(",")
    payload = base64.b64decode(encoded, validate=True)
    if len(payload) > 10 * 1024 * 1024:
        raise ImageTooLarge
    with Image.open(io.BytesIO(payload)) as image:
        if image.format not in {"JPEG", "PNG"}:
            raise UnsupportedImage
        if image.width * image.height > 24_000_000:
            raise ImageTooLarge
        return ImageOps.exif_transpose(image).convert("RGB")


class ImageTooLarge(ValueError):
    pass


class UnsupportedImage(ValueError):
    pass


def run_image_endpoint(analyze):
    if request.method == "OPTIONS":
        return handle_preflight_request()
    try:
        image = read_image()
    except (ImageTooLarge, Image.DecompressionBombError):
        return create_error_response("Image exceeds the size limit", 413)
    except UnsupportedImage:
        return create_error_response("Use a JPEG or PNG image", 415)
    except (UnidentifiedImageError, OSError, ValueError, binascii.Error):
        return create_error_response("Invalid or unreadable image", 400)

    try:
        return analyze(image)
    except Exception:
        traceback.print_exc()
        return create_error_response("Image inference failed", 500)


def classify(image):
    gate = model_manager.get_model("road_classifier")
    if gate is None:
        return create_error_response("Road classifier unavailable", 503)
    result = gate(image)
    return create_success_response({**result, "confidence": result["roadConfidence"]})


def detect(image, include_suggestion=False):
    detector = model_manager.get_model("yolo")
    if detector is None:
        return create_error_response("Damage detector unavailable", 503)
    result = detector(image, include_suggestion=include_suggestion)
    detections, primary, severity, priority = assess_damage(result["detections"], *image.size)
    candidate = result.pop("suggestion")
    suggestion = None
    if candidate:
        _, choice, estimate, _ = assess_damage([candidate], *image.size)
        suggestion = {**choice, "severity": estimate, "severityMethod": "bounding_box_heuristic"}
    return {
        **result, "damageSuggestion": suggestion, "detections": detections, "primary": primary,
        "damageDetected": bool(detections), "yoloInvoked": True,
        "imageSize": list(image.size),
        "severity": severity if detections else None,
        "priority": priority if detections else None,
        "severityMethod": "bounding_box_heuristic" if detections else None,
    }


def handle_yolo_detection_endpoint():
    def detect_only(image):
        result = detect(image)
        return create_success_response(result) if isinstance(result, dict) else result

    return run_image_endpoint(detect_only)


def handle_road_classification_endpoint():
    return run_image_endpoint(classify)


def handle_yolo_info_endpoint():
    info = model_manager.get_model("yolo_info")
    if info is None:
        return create_error_response("Damage detector unavailable", 503)
    return create_success_response(info())


def handle_models_status_endpoint():
    """Handle models status endpoint"""
    try:
        all_status = model_manager.get_all_model_status()
        missing_models = model_manager.get_missing_models()
        
        response_data = {
            "models": all_status,
            "missing_models": missing_models,
            "server_status": "running",
            "version": API_VERSION
        }
        
        return create_success_response(response_data)
        
    except Exception as e:
        print(f"❌ Error getting models status: {e}")
        traceback.print_exc()
        return create_error_response(f"Error getting models status: {str(e)}", 500)


def handle_health_check():
    """Handler for the health check endpoint"""
    from ..core.config import API_VERSION
    
    # Get system info
    system_info = {
        "status": "healthy",
        "api_version": API_VERSION,
        "system": platform.system(),
        "python_version": sys.version.split()[0],
        "timestamp": int(time.time())
    }
    
    # Check models status (lightweight version)
    model_status = {}
    for model_name, status in model_manager.get_all_model_status().items():
        model_status[model_name] = "loaded" if status.get("loaded", False) else "not_loaded"
    
    system_info["models"] = model_status
    
    return jsonify(system_info), 200


def handle_analyze_endpoint():
    def analyze(image):
        gate = model_manager.get_model("road_classifier")
        if gate is None:
            return create_error_response("Road classifier unavailable", 503)
        classification = gate(image)
        if not classification["isRoad"]:
            return create_success_response({
                **classification, "yoloInvoked": False, "damageDetected": False,
                "detections": [], "count": 0, "primary": None, "severity": None,
                "priority": None, "severityMethod": None, "annotated_image": None,
                "imageSize": list(image.size),
            }, "Road surface not detected. Select a clear photo of the road.")
        result = detect(image, include_suggestion=True)
        if not isinstance(result, dict):
            return result
        message = "Analysis complete" if result["damageDetected"] else "No road damage detected"
        return create_success_response({**classification, **result}, message)

    return run_image_endpoint(analyze)
