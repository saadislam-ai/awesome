"""Model definitions shared by training and ONNX export. By Dr. Saad Islam."""
from __future__ import annotations

import torch
import torch.nn as nn
import timm

FUNDUS_TASKS = [
    "dr", "glaucoma", "amd", "cataract", "myopia", "hypertensive", "rvo",
    "disc_edema", "retinal_detachment", "retinitis_pigmentosa", "cscr",
    "macular_scar", "abnormal",
]
DR_GRADES = ["No DR", "Mild NPDR", "Moderate NPDR", "Severe NPDR", "Proliferative DR"]
OCT_TASKS = ["cnv", "drusen", "dme", "erm", "rvo", "vid", "abnormal"]
GATE_LABELS = ["fundus", "oct", "other"]


class CamNet(nn.Module):
    """EfficientNet trunk + global average pooling + linear multi-label head.

    Because the head is linear on top of global average pooling, the class
    activation map (CAM) for task t is W_t . F(h, w) + b_t and its spatial
    mean equals the task logit. The ONNX graph returns the CAMs directly so
    the browser can draw heatmaps without gradients.
    """

    def __init__(self, n_tasks: int, n_grades: int = 0, backbone: str = "efficientnet_b0",
                 pretrained: bool = False, drop: float = 0.3):
        super().__init__()
        self.trunk = timm.create_model(backbone, pretrained=pretrained, num_classes=0, global_pool="")
        c = self.trunk.num_features
        self.drop = nn.Dropout(drop)
        self.head = nn.Linear(c, n_tasks)
        self.grade_head = nn.Linear(c, n_grades) if n_grades else None

    def forward_from_features(self, f: torch.Tensor):
        pooled = f.mean(dim=(2, 3))
        pooled = self.drop(pooled)
        logits = self.head(pooled)
        grade = self.grade_head(pooled) if self.grade_head is not None else None
        return logits, grade

    def forward(self, x: torch.Tensor):
        f = self.trunk(x)
        return self.forward_from_features(f)


class ExportWrapper(nn.Module):
    """Inference graph: returns logits, CAMs (and DR grade logits for fundus)."""

    def __init__(self, net: CamNet):
        super().__init__()
        self.net = net.eval()

    def forward(self, x: torch.Tensor):
        f = self.net.trunk(x)
        pooled = f.mean(dim=(2, 3))
        logits = self.net.head(pooled)
        w = self.net.head.weight  # T x C
        cam = torch.einsum("tc,bchw->bthw", w, f) + self.net.head.bias[None, :, None, None]
        if self.net.grade_head is not None:
            return logits, cam, self.net.grade_head(pooled)
        return logits, cam


def make_gate(pretrained: bool = False) -> nn.Module:
    return timm.create_model("mobilenetv3_small_100", pretrained=pretrained, num_classes=len(GATE_LABELS))
