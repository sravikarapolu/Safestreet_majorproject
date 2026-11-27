# SafeStreet integration audit

The snapshot contains a Flask model service, an Express API backed by MongoDB, a React admin portal, and an Expo field worker app. The existing authenticated proxy is POST /api/fieldworker/damage/analyze. Field workers submit AI reports to /api/fieldworker/damage/ai-reports. Admins review AI reports and can create maintenance reports linked to them for assignment and repair tracking. The backend uses JWTs and tenant isolation. Gemini, Redis, weather, and email are separate integrations.

The project already wires the camera, proxy, bounding-box assessment, and report screens. The audit found incompatible legacy CNN architecture, permissive mock inference paths, stale model status, and a detector class filter that omits checkpoint classes. Mobile currently allows rejected images to proceed and supplies invented default damage classifications. Windows setup also needs a compatible Python dependency set and explicit service commands.

The implementation will use the provided sibling checkpoints through the Flask model manager, preserve the existing API fields and report workflow, and expose the notebook gate threshold and checkpoint detection metadata. The existing severity heuristic will apply only to actual detections. Changes are planned in Flask configuration, loaders and handlers, Express upload/proxy handling, mobile capture, and setup documentation.

## Implementation and model compatibility

The provided CNN checkpoint contains model_state_dict, class_to_idx and img_size. Class 1 is road, and class 0 is non-road. The notebook trains MobileNetV2 with a dropout 0.3 and single-logit output, then uses sigmoid on the logit. Evaluation resizes the RGB image to 224 × 224 and normalizes with ImageNet mean and standard deviation. The saved file lacks threshold, so inference uses the notebook loader's 0.35 default. The CNN was initialized by loading the supplied weights on CPU.

The detector loaded best.pt using Ultralytics 8.3.167. Checkpoint training metadata reports version 8.4.218, detection task, and image size 640. Its class order matches data.yaml exactly. IDs 0–7 map to D00, D10, D20, D40, D50, D60, D70 and D80. The accompanying best.yaml contains training arguments, including yolov8s.pt as the training model, and does not define the layer graph. The notebook uses a 0.30 confidence threshold and 0.50 NMS IoU. The app preserves all eight class codes and uses the repository's display names when documented.

Flask loads both models once per process. The unified endpoint verifies JPEG/PNG content, enforces the byte and pixel limits, and applies EXIF orientation before model inference. Annotations and pixel coordinates use that oriented image. Non-road results stop after CNN inference. Missing required models return HTTP 503. No-box results return null severity and priority. Severity uses the existing class base score and top-confidence box coverage, with a priority increase for more than two boxes. It is a screening estimate based on the photo.

The mobile capture screen displays the classification, detection confidence and estimated severity, and submits successful detections to the authenticated AI report endpoint. Reports preserve detections, priority and annotations for the existing admin review and repair workflow. The smoke script accepts a known-positive sample and requires real detections before attempting submission.

## Files changed

- AI service entry point, configuration, model manager, request handlers, assessment display fallback, and new RoadGate and DamageDetector modules.
- Express analysis controller, field-worker damage routes, AI report schema, admin report serialization, and smoke script.
- Expo CameraScreen and admin AiReportsDialog.
- Environment templates, Windows requirements, README, ignore rules, and this documentation. Test evidence is under test-artifacts.

The CNN notebook trains for up to 20 epochs using BCEWithLogitsLoss and AdamW at 0.0001. It selects a checkpoint by validation loss and includes a validation threshold search targeting 95% road recall. The delivered checkpoint predates or omits that tuned threshold field. The local source is a downloaded snapshot without Git metadata.
