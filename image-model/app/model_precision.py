from __future__ import annotations

import hashlib
import os
import tempfile
import logging
import warnings
from pathlib import Path
from typing import TYPE_CHECKING

import onnx
import onnxruntime as ort
from onnxconverter_common import float16

if TYPE_CHECKING:
    from insightface.app import FaceAnalysis


def fp16_model_path(source: str | Path) -> Path:
    """Cache a separate FP16 graph; leave the downloaded FP32 model untouched."""
    source = Path(source)
    with source.open("rb") as stream:
        digest = hashlib.file_digest(stream, "sha256").hexdigest()
    cache = source.parent / ".fp16-v1"
    target = cache / f"{source.stem}-{digest}.onnx"
    if target.is_file():
        return target

    # Converter emits one warning per tiny weight. Count only its known
    # precision-clipping warnings, without hiding unrelated conversion errors.
    with warnings.catch_warnings(record=True) as recorded:
        warnings.simplefilter("always", UserWarning)
        model = float16.convert_float_to_float16(onnx.load(str(source)), keep_io_types=True)
    clipped = 0
    for warning in recorded:
        if warning.category is UserWarning and "the float32 number" in str(warning.message) and "will be truncated" in str(warning.message):
            clipped += 1
        else:
            warnings.showwarning(warning.message, warning.category, warning.filename, warning.lineno)
    if clipped:
        logging.getLogger("uvicorn.error").warning("FP16 conversion: %s small/large constant clipping warnings for %s; original FP32 graph preserved", clipped, source.name)
    onnx.checker.check_model(model)
    cache.mkdir(parents=True, exist_ok=True)
    descriptor, temporary_name = tempfile.mkstemp(suffix=".onnx", dir=cache)
    os.close(descriptor)
    temporary = Path(temporary_name)
    try:
        onnx.save(model, str(temporary))
        temporary.replace(target)
    finally:
        temporary.unlink(missing_ok=True)
    return target


def configure_model_precision(
    app: FaceAnalysis,
    precision: str,
    session_options: ort.SessionOptions,
) -> None:
    if precision not in {"fp16", "fp32"}:
        raise ValueError("MODEL_PRECISION must be fp16 or fp32")
    if precision == "fp32":
        return

    from insightface.model_zoo import get_model

    for task, original in list(app.models.items()):
        converted = get_model(
            str(fp16_model_path(original.model_file)),
            providers=["CPUExecutionProvider"],
            sess_options=session_options,
        )
        if converted is None or converted.taskname != task:
            raise RuntimeError(f"FP16 conversion changed the {task} model contract")
        # Conversion adds Cast nodes. Preserve preprocessing detected from the
        # original graph rather than relying on its new first few node names.
        converted.input_mean = original.input_mean
        converted.input_std = original.input_std
        app.models[task] = converted
    app.det_model = app.models["detection"]
