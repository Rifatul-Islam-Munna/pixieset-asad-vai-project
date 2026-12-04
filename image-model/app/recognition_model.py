"""Pinned recognition adapters. SCRFD remains the shared detector."""
from __future__ import annotations

from pathlib import Path
from typing import Any

import numpy as np
import onnxruntime as ort

from .scan_batch import effective_model_precision

FACELIVTV2_MODEL = "facelivtv2_m"
FACELIVTV2_EMBEDDING_VERSION = "facelivtv2_m_fp32_b556d40d_v1"
FACELIVTV2_INT8_EMBEDDING_VERSION = "facelivtv2_m_int8_dynamic_b556d40d_v1"
FACELIVTV2_CHECKPOINT_SHA256 = "b556d40df7a442e7300a8b00a115ca3b0074eb7585c6d691e71b52a96d27733b"
FACELIVTV2_SOURCE_COMMIT = "1528c71b9180df6d85353c2591856be9a1a1a2e9"


def selected_model_precision(name: str, requested: str, allow_cpu_fp16: bool = False) -> str:
    if name not in {"buffalo_s", FACELIVTV2_MODEL}:
        raise ValueError("MODEL_NAME must be buffalo_s or facelivtv2_m")
    if requested == "int8":
        if name != FACELIVTV2_MODEL:
            raise ValueError("MODEL_PRECISION=int8 is supported only with MODEL_NAME=facelivtv2_m")
        return "int8"
    precision = effective_model_precision(requested, allow_cpu_fp16)
    if name == FACELIVTV2_MODEL and precision != "fp32":
        raise ValueError("FaceLiVTv2-M supports fp32 or int8; fp16 is benchmark-only")
    return precision


def selected_model_version(name: str, precision: str = "fp32") -> str:
    if name == "buffalo_s" and precision in {"fp32", "fp16"}:
        return "buffalo_s"
    if name == FACELIVTV2_MODEL:
        if precision == "fp32":
            return FACELIVTV2_EMBEDDING_VERSION
        if precision == "int8":
            return FACELIVTV2_INT8_EMBEDDING_VERSION
    raise ValueError("Unsupported model/precision combination")


def preprocess_facelivtv2(crops: list[np.ndarray]) -> np.ndarray:
    """Upstream RGB ToTensor + Normalize(mean=.5, std=.5), from BGR crops."""
    if not 1 <= len(crops) <= 32:
        raise ValueError("Recognition expects 1-32 aligned crops")
    for crop in crops:
        if crop.shape != (112, 112, 3) or crop.dtype != np.uint8:
            raise ValueError("Expected uint8 BGR 112x112 crop")
    bgr = np.stack(crops)
    return np.ascontiguousarray(bgr[:, :, :, ::-1].transpose(0, 3, 1, 2), dtype=np.float32) / np.float32(127.5) - np.float32(1.0)


class FaceLiVTv2Recognition:
    input_size = (112, 112)
    taskname = "recognition"

    def __init__(self, path: str | Path, session_options: ort.SessionOptions, precision: str = "fp32"):
        self.precision = precision
        self.embedding_version = selected_model_version(FACELIVTV2_MODEL, precision)
        path = Path(path)
        if not path.is_file():
            raise RuntimeError("FaceLiVTv2-M ONNX is missing. Build the image with INCLUDE_FACELIVTV2=true.")
        self.session = ort.InferenceSession(str(path), sess_options=session_options, providers=["CPUExecutionProvider"])
        self._validate()

    def _validate(self):
        inputs = self.session.get_inputs()
        outputs = self.session.get_outputs()
        metadata = self.session.get_modelmeta().custom_metadata_map
        required = {
            "architecture": FACELIVTV2_MODEL,
            "checkpoint_sha256": FACELIVTV2_CHECKPOINT_SHA256,
            "source_commit": FACELIVTV2_SOURCE_COMMIT,
            "quantization": "int8-dynamic-linear" if self.precision == "int8" else "fp32",
            "embedding_model_version": self.embedding_version,
        }
        if metadata.get("evaluation_only") == "true" or any(metadata.get(key) != value for key, value in required.items()):
            raise RuntimeError("Unexpected FaceLiVTv2-M model fingerprint; refusing incompatible weights")
        if len(inputs) != 1 or len(outputs) != 1:
            raise RuntimeError("Unexpected recognition graph IO")
        self.input_shape = inputs[0].shape
        if (inputs[0].type != "tensor(float)" or len(self.input_shape) != 4 or
            self.input_shape[1:] != [3, 112, 112] or isinstance(self.input_shape[0], int) or
            outputs[0].type != "tensor(float)" or len(outputs[0].shape) != 2 or outputs[0].shape[1] != 512):
            raise RuntimeError("FaceLiVTv2-M needs dynamic FP32 input and 512-value output")
        self.input_name = inputs[0].name
        self.output_name = outputs[0].name

    def get_feat(self, crops: list[np.ndarray] | np.ndarray) -> np.ndarray:
        if isinstance(crops, np.ndarray) and crops.ndim == 3:
            crops = [crops]
        values = self.session.run([self.output_name], {self.input_name: preprocess_facelivtv2(list(crops))})[0]
        if values.shape != (len(crops), 512) or not np.isfinite(values).all() or np.any(np.linalg.norm(values, axis=1) <= 0):
            raise RuntimeError("Invalid FaceLiVTv2-M output")
        return values
