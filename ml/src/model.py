"""A small CNN for classifying 28x28 sketches.

Input:  float tensor of shape (N, 1, 28, 28) with raw pixel values 0-255
        (ink = 255, background = 0), exactly what render.py produces.
Output: logits of shape (N, num_classes). Apply softmax for probabilities.

The /255 scaling happens inside the model, so the exported ONNX model takes
raw pixels and the browser doesn't need to know about normalization.
"""

import torch
from torch import nn


def conv_block(in_ch: int, out_ch: int) -> nn.Sequential:
    """Two 3x3 convolutions (with batch norm + ReLU), then halve the image size."""
    return nn.Sequential(
        nn.Conv2d(in_ch, out_ch, kernel_size=3, padding=1, bias=False),
        nn.BatchNorm2d(out_ch),
        nn.ReLU(inplace=True),
        nn.Conv2d(out_ch, out_ch, kernel_size=3, padding=1, bias=False),
        nn.BatchNorm2d(out_ch),
        nn.ReLU(inplace=True),
        nn.MaxPool2d(2),
    )


class SketchCNN(nn.Module):
    def __init__(self, num_classes: int, width: int = 32, dropout: float = 0.3):
        super().__init__()
        self.features = nn.Sequential(
            conv_block(1, width),              # 28x28 -> 14x14
            conv_block(width, width * 2),      # 14x14 -> 7x7
            conv_block(width * 2, width * 4),  # 7x7   -> 3x3
        )
        self.head = nn.Sequential(
            nn.AdaptiveAvgPool2d(1),           # average each feature map to one number
            nn.Flatten(),
            nn.Dropout(dropout),
            nn.Linear(width * 4, num_classes),
        )

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        x = x / 255.0
        return self.head(self.features(x))


def count_parameters(model: nn.Module) -> int:
    return sum(p.numel() for p in model.parameters() if p.requires_grad)