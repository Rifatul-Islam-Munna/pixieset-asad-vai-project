"""Quality gates for detections, before expensive recognition."""
from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np


@dataclass(frozen=True)
class FaceQuality:
    min_pixels: float
    confidence: float
    sharpness: float
    visible_fraction: float

    def payload(self) -> dict[str, float]:
        return {
            "minPixels": round(self.min_pixels, 2),
            "confidence": round(self.confidence, 6),
            "sharpness": round(self.sharpness, 2),
            "visibleFraction": round(self.visible_fraction, 4),
        }


def detection_geometry(
    bbox: np.ndarray, landmarks: np.ndarray, confidence: float,
    width: int, height: int, min_pixels: float, min_confidence: float,
    min_visible: float,
) -> tuple[np.ndarray, float] | None:
    """Reject weak, tiny or cut-off detections; do not reject position alone."""
    if bbox.shape != (4,) or landmarks.shape != (5, 2):
        return None
    if not np.isfinite(bbox).all() or not np.isfinite(landmarks).all():
        return None
    if not math.isfinite(confidence) or confidence < min_confidence:
        return None
    x1, y1, x2, y2 = (float(v) for v in bbox)
    bw, bh = x2 - x1, y2 - y1
    if bw <= 0 or bh <= 0 or min(bw, bh) < min_pixels:
        return None
    if not 0.40 <= bw / bh <= 1.65:
        return None
    clipped = np.array([max(0., x1), max(0., y1), min(float(width), x2), min(float(height), y2)], dtype=np.float32)
    cw, ch = float(clipped[2] - clipped[0]), float(clipped[3] - clipped[1])
    if min(cw, ch) < min_pixels:
        return None
    visible = cw * ch / (bw * bh)
    if visible < min_visible:
        return None
    # All five landmarks must be inside the available image. Allow modest box
    # variation to preserve tilted/profile detections, but reject degenerate
    # landmark layouts and obvious non-face detections.
    if (landmarks[:, 0] < 0).any() or (landmarks[:, 0] >= width).any() or (landmarks[:, 1] < 0).any() or (landmarks[:, 1] >= height).any():
        return None
    if (landmarks[:, 0] < x1 - bw * .12).any() or (landmarks[:, 0] > x2 + bw * .12).any() or (landmarks[:, 1] < y1 - bh * .12).any() or (landmarks[:, 1] > y2 + bh * .12).any():
        return None
    eye_span = float(np.linalg.norm(landmarks[0] - landmarks[1]))
    mouth_span = float(np.linalg.norm(landmarks[3] - landmarks[4]))
    eye_mid = (landmarks[0] + landmarks[1]) / 2
    mouth_mid = (landmarks[3] + landmarks[4]) / 2
    if eye_span < bw * .14 or mouth_span < bw * .08 or float(np.linalg.norm(eye_mid - mouth_mid)) < bh * .18:
        return None
    return clipped, visible


def sharpness_score(gray: np.ndarray) -> float:
    """Variance of the 4-neighbor Laplacian on a standardized grayscale crop."""
    if gray.ndim != 2 or min(gray.shape) < 3:
        return 0.0
    x = gray.astype(np.float32, copy=False)
    middle = x[1:-1, 1:-1]
    lap = x[:-2, 1:-1] + x[2:, 1:-1] + x[1:-1, :-2] + x[1:-1, 2:] - 4 * middle
    return float(np.var(lap))


def assess_face(image: np.ndarray, bbox: np.ndarray, landmarks: np.ndarray,
                confidence: float, min_pixels: float, min_confidence: float,
                min_visible: float, min_sharpness: float) -> tuple[np.ndarray, FaceQuality] | None:
    geometry = detection_geometry(bbox, landmarks, confidence, image.shape[1], image.shape[0], min_pixels, min_confidence, min_visible)
    if geometry is None:
        return None
    clipped, visible = geometry
    # Check the face itself, not the full photo or padded aligned crop.
    # Rescale to a fixed 32x32 grid for a more comparable blur score.
    import cv2
    x1, y1, x2, y2 = clipped
    left, top = math.ceil(float(x1)), math.ceil(float(y1))
    right, bottom = math.floor(float(x2)), math.floor(float(y2))
    if right <= left or bottom <= top:
        return None
    crop = image[top:bottom, left:right]
    gray = cv2.cvtColor(crop, cv2.COLOR_BGR2GRAY)
    # Exclude the outer strip so unrelated clothing/background cannot dominate.
    pad_x, pad_y = int(gray.shape[1] * .12), int(gray.shape[0] * .12)
    inner = gray[pad_y:gray.shape[0]-pad_y, pad_x:gray.shape[1]-pad_x]
    if inner.size == 0:
        return None
    sample = cv2.resize(inner, (32, 32), interpolation=cv2.INTER_AREA)
    sharpness = sharpness_score(sample)
    if not math.isfinite(sharpness) or sharpness < min_sharpness:
        return None
    return clipped, FaceQuality(min(float(x2-x1), float(y2-y1)), confidence, sharpness, visible)
