"""Compare precisions on the actual CPU/container. Synthetic tensors only."""
from __future__ import annotations

import argparse
import json
import os
import platform
import tempfile
from pathlib import Path

import numpy as np
import onnxruntime as ort

from prepare_facelivtv2 import benchmark, normalized_outputs, run, session


def compare(source: Path, target: Path, threads: int) -> dict:
    rng = np.random.default_rng(92)
    x = rng.uniform(-1, 1, (10, 3, 112, 112)).astype(np.float32)
    left_runner = session(source, threads)
    right_runner = session(target, threads)
    left = normalized_outputs(run(left_runner, x), len(x))
    right = normalized_outputs(run(right_runner, x), len(x))
    cosine = (left * right).sum(axis=1)
    return {"synthetic_cosine_min": float(cosine.min()), "synthetic_cosine_mean": float(cosine.mean())}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model-path", type=Path, default=Path("/opt/face-models/facelivtv2_m.fp32.onnx"))
    parser.add_argument("--threads", type=int, default=3, choices=[1, 2, 3])
    parser.add_argument("--runs", type=int, default=30)
    parser.add_argument("--fp16", action="store_true")
    parser.add_argument("--int8-model-path", type=Path, help="Optional prebuilt INT8 graph; defaults to the bundled sibling graph")
    parser.add_argument("--baseline", type=Path, help="Optional buffalo_s recognition ONNX for timing only")
    args = parser.parse_args()
    if not 1 <= args.runs <= 100:
        parser.error("--runs must be 1-100")
    cpu_model = platform.processor() or platform.machine()
    flags = []
    cpuinfo = Path("/proc/cpuinfo")
    if cpuinfo.exists():
        for line in cpuinfo.read_text(errors="replace").splitlines():
            key, _, value = line.partition(":")
            if key.strip() == "model name":
                cpu_model = value.strip()
            if key.strip() in {"flags", "Features"}:
                flags = [flag for flag in value.split() if flag.startswith(("avx", "sse", "amx", "asimd", "dotprod"))]
                break
    result = {"platform": platform.platform(), "cpu_model": cpu_model, "cpu_flags": flags,
              "logical_cpus_visible": os.cpu_count(), "onnxruntime": ort.__version__,
              "threads": args.threads, "note": "Synthetic recognition crops only; not accuracy or full-photo throughput.",
              "fp32": benchmark(args.model_path, args.threads, args.runs)}
    with tempfile.TemporaryDirectory(prefix="facelivtv2-runtime-") as work:
        dynamic = Path(work) / "dynamic-linear-int8.onnx"
        try:
            bundled = args.int8_model_path or args.model_path.with_name("facelivtv2_m.int8-dynamic-linear.onnx")
            if bundled.is_file():
                dynamic = bundled
                graph_source = "packaged"
            elif args.int8_model_path:
                raise FileNotFoundError(str(bundled))
            else:
                from onnxruntime.quantization import QuantType, quantize_dynamic
                quantize_dynamic(str(args.model_path), str(dynamic), weight_type=QuantType.QInt8,
                                 op_types_to_quantize=["MatMul", "Gemm"], per_channel=True)
                graph_source = "temporary experimental export"
            result["int8_dynamic_linear"] = {"graph_source": graph_source,
                                            "timing": benchmark(dynamic, args.threads, args.runs),
                                            **compare(args.model_path, dynamic, args.threads)}
        except Exception as error:
            result["int8_dynamic_linear"] = {"unsupported": str(error)}
        if args.fp16:
            try:
                import onnx
                from onnxconverter_common import float16
                half = Path(work) / "fp16.onnx"
                converted = float16.convert_float_to_float16(onnx.load(str(args.model_path)), keep_io_types=True)
                onnx.save(converted, str(half))
                result["fp16"] = {"timing": benchmark(half, args.threads, args.runs),
                                  **compare(args.model_path, half, args.threads)}
            except Exception as error:
                result["fp16"] = {"unsupported": str(error)}
    if args.baseline:
        try:
            result["buffalo_s"] = benchmark(args.baseline, args.threads, args.runs)
        except Exception as error:
            result["buffalo_s"] = {"unsupported": str(error)}
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
