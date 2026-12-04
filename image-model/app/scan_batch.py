"""Bounded CPU recognition batches, independent of the inference runtime."""
from __future__ import annotations

import logging
import math
from dataclasses import dataclass
from typing import Any, Callable

import numpy as np
from .face_quality import FaceQuality

def effective_model_precision(requested: str, allow_cpu_fp16: bool = False) -> str:
    if requested not in {"fp32", "fp16"}:
        raise ValueError("MODEL_PRECISION must be fp16 or fp32")
    return "fp16" if requested == "fp16" and allow_cpu_fp16 else "fp32"

@dataclass
class Candidate:
    bbox: np.ndarray
    kps: np.ndarray | None
    score: float
    embedding: np.ndarray
    quality: FaceQuality | None = None

def normalize_embedding(value: Any) -> np.ndarray | None:
    embedding = np.asarray(value, dtype=np.float32).reshape(-1)
    norm = float(np.linalg.norm(embedding))
    if not math.isfinite(norm) or norm <= 0:
        return None
    return embedding / norm


@dataclass
class PendingFace:
    bbox: np.ndarray
    kps: np.ndarray | None
    score: float
    crop: np.ndarray
    quality: FaceQuality | None = None

def iou(a: np.ndarray, b: np.ndarray) -> float:
    left = max(float(a[0]), float(b[0]))
    top = max(float(a[1]), float(b[1]))
    right = min(float(a[2]), float(b[2]))
    bottom = min(float(a[3]), float(b[3]))
    intersection = max(0.0, right - left) * max(0.0, bottom - top)
    area_a = max(0.0, float(a[2] - a[0])) * max(0.0, float(a[3] - a[1]))
    area_b = max(0.0, float(b[2] - b[0])) * max(0.0, float(b[3] - b[1]))
    union = area_a + area_b - intersection
    return intersection / union if union > 0 else 0.0

def unique_detection_crops(candidates: list[PendingFace]) -> list[PendingFace]:
    """Avoid embedding near-identical detections from overlapping scans."""
    unique: list[PendingFace] = []
    for candidate in sorted(candidates, key=lambda item: item.score, reverse=True):
        if not any(iou(candidate.bbox, accepted.bbox) >= 0.85 for accepted in unique):
            unique.append(candidate)
    return unique


def embed_crops(recognition: Any, candidates: list[PendingFace], configured_batch: int, on_batch: Callable[[], None] = lambda: None, check: Callable[[], None] = lambda: None) -> list[Candidate]:
    if not candidates:
        return []
    shape = getattr(recognition, "input_shape", None)
    fixed_batch = shape[0] if shape else None
    if isinstance(fixed_batch, int) and fixed_batch > 32:
        raise RuntimeError("Recognition graph requires an unsupported batch size")
    dynamic = not isinstance(fixed_batch, int) or fixed_batch < 1
    batch_size = max(1, min(32, configured_batch)) if dynamic else fixed_batch
    if getattr(recognition, "_single_face_only", False) and dynamic:
        batch_size = 1

    def infer(crops: list[np.ndarray]) -> np.ndarray:
        values = np.asarray(recognition.get_feat(crops))
        if values.size != len(crops) * 512:
            raise RuntimeError("Unexpected recognition embedding dimensions")
        return values.reshape(len(crops), 512)

    output: list[Candidate] = []
    start = 0
    while start < len(candidates):
        check()
        chunk = candidates[start:start + batch_size]
        crops = [item.crop for item in chunk]
        if not dynamic and fixed_batch > len(crops):
            crops.extend([crops[-1]] * (fixed_batch - len(crops)))
        try:
            embeddings = infer(crops)
        except Exception:
            check()
            # Some nominally dynamic exports contain a fixed reshape. Fall back
            # once per worker, never repeatedly retry a failed multi-face batch.
            if not dynamic or batch_size == 1:
                raise
            recognition._single_face_only = True
            logging.getLogger("uvicorn.error").warning("Recognition graph rejected batching; using one crop per inference")
            batch_size = 1
            continue
        check()
        for item, raw in zip(chunk, embeddings):
            embedding = normalize_embedding(raw)
            if embedding is None:
                raise RuntimeError("Invalid recognition embedding")
            output.append(Candidate(item.bbox, item.kps, item.score, embedding, item.quality))
        start += len(chunk)
        on_batch()
    return output
