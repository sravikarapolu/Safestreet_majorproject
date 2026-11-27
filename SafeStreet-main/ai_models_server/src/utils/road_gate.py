"""MobileNetV2 road gate from cnn_model.ipynb."""
import torch
from torch import nn
from torchvision import models, transforms


class RoadGate:
    def __init__(self, checkpoint_path):
        checkpoint = torch.load(checkpoint_path, map_location="cpu", weights_only=True)
        if checkpoint["class_to_idx"] != {"non_road": 0, "road": 1}:
            raise ValueError("Unexpected road gate class mapping")
        size = checkpoint["img_size"]
        self.threshold = float(checkpoint.get("threshold", 0.35))
        self.transform = transforms.Compose([
            transforms.Resize((size, size)),
            transforms.ToTensor(),
            transforms.Normalize([0.485, 0.456, 0.406], [0.229, 0.224, 0.225]),
        ])
        self.model = models.mobilenet_v2(weights=None)
        self.model.classifier = nn.Sequential(
            nn.Dropout(0.3), nn.Linear(self.model.classifier[1].in_features, 1)
        )
        self.model.load_state_dict(checkpoint["model_state_dict"])
        self.model.eval()

    @torch.inference_mode()
    def __call__(self, image):
        probability = torch.sigmoid(self.model(self.transform(image).unsqueeze(0))).item()
        is_road = probability >= self.threshold
        return {
            "isRoad": is_road,
            "roadProbability": probability,
            "roadConfidence": probability if is_road else 1 - probability,
            "roadThreshold": self.threshold,
        }
