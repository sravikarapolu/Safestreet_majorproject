"""Inference with the supplied Ultralytics road damage checkpoint."""
import base64
import io
from pathlib import Path

from PIL import Image, ImageDraw
from ultralytics import YOLO

from .damage_assessment import get_damage_type


class DamageDetector:
    confidence = 0.30
    iou = 0.50
    suggestion_floor = 0.10

    def __init__(self, checkpoint_path):
        path = Path(checkpoint_path).resolve(strict=True)
        self.model = YOLO(str(path), task="detect")
        self.image_size = int(self.model.ckpt["train_args"]["imgsz"])

    def info(self):
        names = list(self.model.names.values())
        return {
            "loaded": True, "model_type": "YOLOv8",
            "classes": names, "model_classes": names, "road_damage_classes": names,
            "is_yolov8": True, "is_road_damage_model": True,
            "confidence_threshold": self.confidence, "iou": self.iou,
            "image_size": self.image_size, "checkpoint_version": self.model.ckpt.get("version"),
        }

    def __call__(self, image, include_suggestion=False):
        result = self.model.predict(
            image, imgsz=self.image_size, conf=self.suggestion_floor if include_suggestion else self.confidence, iou=self.iou,
            verbose=False, device="cpu",
        )[0]
        detections = []
        suggestion = None
        annotated = image.copy()
        draw = ImageDraw.Draw(annotated)
        for box in result.boxes.cpu():
            class_id = int(box.cls.item())
            code = result.names[class_id]
            confidence = float(box.conf.item())
            bbox = box.xyxy[0].tolist()
            detection = {"class": code, "classId": class_id, "confidence": confidence, "bbox": bbox}
            if confidence < self.confidence:
                if suggestion is None or confidence > suggestion["confidence"]:
                    suggestion = detection
                continue
            detections.append(detection)
            x, y = bbox[:2]
            draw.rectangle(bbox, outline="#ffcc33", width=max(2, image.width // 400))
            draw.text((x, max(0, y - 15)), f"{get_damage_type(code)} {confidence:.0%}",
                      fill="white", stroke_width=2, stroke_fill="black")
        output = io.BytesIO()
        annotated.save(output, format="JPEG", quality=85)
        return {"detections": detections, "count": len(detections),
                "suggestion": suggestion if not detections else None,
                "annotated_image": base64.b64encode(output.getvalue()).decode("ascii")}
