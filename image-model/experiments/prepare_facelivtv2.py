"""Offline model conversion and CPU timing. No server, database or gallery access."""
from __future__ import annotations

import argparse
import hashlib
import json
import subprocess
import sys
import time
from pathlib import Path

import numpy as np


def sha256(path: Path) -> str:
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def normalized_outputs(values: np.ndarray, count: int) -> np.ndarray:
    if values.shape != (count, 512) or not np.isfinite(values).all():
        raise RuntimeError("Expected finite N x 512 model output")
    norms = np.linalg.norm(values, axis=1, keepdims=True)
    if not np.all(norms > 0):
        raise RuntimeError("Zero model output")
    return values / norms


def session(path: Path, threads: int):
    import onnxruntime as ort

    options = ort.SessionOptions()
    options.intra_op_num_threads = threads
    options.inter_op_num_threads = 1
    options.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
    options.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
    options.add_session_config_entry("session.intra_op.allow_spinning", "0")
    options.add_session_config_entry("session.inter_op.allow_spinning", "0")
    return ort.InferenceSession(str(path), options, providers=["CPUExecutionProvider"])


def run(session, x):
    return session.run(None, {session.get_inputs()[0].name: x})[0]


def benchmark(path: Path, threads: int, runs: int) -> dict:
    runner = session(path, threads)
    results = {}
    fixed = runner.get_inputs()[0].shape[0]
    for n in (1, 8, 10):
        if isinstance(fixed, int) and fixed != n:
            results[str(n)] = {"unsupported": "fixed batch"}
            continue
        x = np.random.default_rng(45 + n).uniform(-1, 1, (n, 3, 112, 112)).astype(np.float32)
        for _ in range(3):
            normalized_outputs(run(runner, x), n)
        elapsed = []
        for _ in range(runs):
            start = time.perf_counter()
            result = run(runner, x)
            elapsed.append(1000 * (time.perf_counter() - start))
            normalized_outputs(result, n)
        p50 = float(np.median(elapsed))
        results[str(n)] = {"p50_batch_ms": round(p50, 3), "p95_batch_ms": round(float(np.percentile(elapsed, 95)), 3),
                           "p50_item_ms": round(p50 / n, 3), "items_per_second": round(1000 * n / p50, 1)}
    return {"model_bytes": path.stat().st_size, "threads": threads, "runs": runs, "batches": results}


def set_metadata(path: Path, metadata: dict[str, str]):
    import onnx

    graph = onnx.load(str(path))
    # Quantization inherits the source metadata; replace keys rather than
    # producing duplicate properties that ONNX validation rejects.
    combined = {item.key: item.value for item in graph.metadata_props}
    combined.update(metadata)
    del graph.metadata_props[:]
    for key, value in sorted(combined.items()):
        item = graph.metadata_props.add()
        item.key, item.value = key, value
    onnx.checker.check_model(graph)
    onnx.save(graph, str(path))


def export_model(args):
    import torch
    import onnx
    from onnxruntime.quantization import (
        CalibrationDataReader, CalibrationMethod, QuantFormat, QuantType,
        quantize_dynamic, quantize_static,
    )

    if args.threads < 1 or args.threads > 3 or args.runs < 1 or args.runs > 100:
        raise ValueError("Use 1-3 threads and 1-100 runs")
    if sha256(args.checkpoint) != args.checkpoint_sha256.lower():
        raise ValueError("Checkpoint checksum mismatch")
    commit = subprocess.check_output(["git", "-C", str(args.source), "rev-parse", "HEAD"], text=True).strip()
    if commit != args.source_commit:
        raise ValueError("Unexpected upstream source commit")
    if subprocess.check_output(["git", "-C", str(args.source), "status", "--porcelain"], text=True).strip():
        raise ValueError("Upstream checkout must be clean")
    # The caller supplies the explicitly reviewed, pinned upstream checkout.
    sys.path.insert(0, str(args.source.resolve()))
    from backbones import get_model, reparameterize

    torch.set_num_threads(args.threads)
    torch.set_num_interop_threads(1)
    torch.manual_seed(42)
    model = get_model("facelivtv2_m")
    state = torch.load(args.checkpoint, map_location="cpu", weights_only=True)
    model.load_state_dict(state, strict=True)
    model.eval()
    sample = torch.rand(2, 3, 112, 112) * 2 - 1
    with torch.no_grad():
        reference = model(sample).detach().cpu().numpy()
        if not args.no_reparameterize:
            model = reparameterize(model).eval()
            fused = model(sample).detach().cpu().numpy()
            np.testing.assert_allclose(normalized_outputs(fused, 2), normalized_outputs(reference, 2), atol=2e-4, rtol=2e-3)

    args.out.mkdir(parents=True, exist_ok=True)
    fp32 = args.out / "facelivtv2_m.fp32.onnx"
    method = "static-qdq" if args.calibration else "dynamic-linear"
    int8 = args.out / ("facelivtv2_m.int8-" + method + ".onnx")
    if fp32.exists() or int8.exists():
        raise FileExistsError("Choose a fresh output directory; never overwrite existing model artifacts")
    torch.onnx.export(model, sample[:1], str(fp32), input_names=["data"], output_names=["embedding"],
                      dynamic_axes={"data": {0: "batch"}, "embedding": {0: "batch"}},
                      opset_version=17, dynamo=False, do_constant_folding=True)
    onnx.checker.check_model(onnx.load(str(fp32)))
    fp_session = session(fp32, args.threads)
    np.testing.assert_allclose(normalized_outputs(run(fp_session, sample.numpy()), 2),
                               normalized_outputs(reference, 2), atol=2e-4, rtol=2e-3)
    # Package both pinned runtime graphs. Static calibration experiments are
    # not supported by the runtime contract.
    if args.export_only:
        if (args.checkpoint_sha256.lower() != "b556d40df7a442e7300a8b00a115ca3b0074eb7585c6d691e71b52a96d27733b" or
            commit != "1528c71b9180df6d85353c2591856be9a1a1a2e9" or args.no_reparameterize or args.calibration or args.reduce_range):
            raise ValueError("Packaged FP32 model requires the pinned weights and fused export")
        set_metadata(fp32, {
            "architecture": "facelivtv2_m", "checkpoint_sha256": args.checkpoint_sha256.lower(),
            "source_commit": commit, "quantization": "fp32",
            "embedding_model_version": "facelivtv2_m_fp32_b556d40d_v1",
        })
        print("Packaged FP32 ONNX:", fp32, "SHA256:", sha256(fp32))
        quantize_dynamic(str(fp32), str(int8), weight_type=QuantType.QInt8,
                         op_types_to_quantize=["MatMul", "Gemm"], per_channel=True,
                         reduce_range=False)
        graph = onnx.load(str(int8))
        if not any(node.op_type in {"MatMulInteger", "QLinearMatMul", "DynamicQuantizeLinear"}
                   for node in graph.graph.node):
            raise RuntimeError("INT8 export contains no quantized linear operators")
        set_metadata(int8, {
            "architecture": "facelivtv2_m", "checkpoint_sha256": args.checkpoint_sha256.lower(),
            "source_commit": commit, "quantization": "int8-dynamic-linear",
            "embedding_model_version": "facelivtv2_m_int8_dynamic_b556d40d_v1",
            "evaluation_only": "false",
        })
        int_session = session(int8, args.threads)
        rng = np.random.default_rng(123)
        for n in (1, 8, 10):
            x = rng.uniform(-1, 1, (n, 3, 112, 112)).astype(np.float32)
            left = normalized_outputs(run(fp_session, x), n)
            right = normalized_outputs(run(int_session, x), n)
            agreement = float(np.min(np.sum(left * right, axis=1)))
            if agreement < .98:
                raise RuntimeError("INT8 synthetic output agreement too low: " + str(agreement))
            print("INT8 batch", n, "synthetic cosine min:", agreement)
        print("Packaged dynamic INT8 ONNX:", int8, "SHA256:", sha256(int8))
        return
    if args.calibration:
        # Caller-provided, appropriately authorized representative input tensors.
        # This script never reads from a gallery or downloads calibration photos.
        data = np.load(args.calibration, mmap_mode="r", allow_pickle=False)
        if data.dtype != np.float32 or data.ndim != 4 or tuple(data.shape[1:]) != (3, 112, 112) or len(data) < 32:
            raise ValueError("Calibration must be float32 NCHW RGB [-1,1], at least 32 samples")
        class Reader(CalibrationDataReader):
            def __init__(self):
                self.offset = 0
            def get_next(self):
                if self.offset >= len(data):
                    return None
                batch = np.ascontiguousarray(data[self.offset:self.offset+8])
                self.offset += len(batch)
                if not np.isfinite(batch).all() or batch.min() < -1.001 or batch.max() > 1.001:
                    raise ValueError("Invalid calibration tensor")
                return {"data": batch}
            def rewind(self):
                self.offset = 0
        quantize_static(str(fp32), str(int8), Reader(), quant_format=QuantFormat.QDQ,
                        activation_type=QuantType.QInt8, weight_type=QuantType.QInt8,
                        op_types_to_quantize=["Conv", "MatMul", "Gemm"], per_channel=True,
                        reduce_range=args.reduce_range, calibrate_method=CalibrationMethod.MinMax)
    else:
        # Partial INT8 experiment only: no synthetic calibration pretending to
        # establish real-world accuracy. Quantize the linear operators.
        quantize_dynamic(str(fp32), str(int8), weight_type=QuantType.QInt8,
                         op_types_to_quantize=["MatMul", "Gemm"], per_channel=True,
                         reduce_range=args.reduce_range)
    graph = onnx.load(str(int8))
    ops = {node.op_type for node in graph.graph.node}
    if not ops.intersection({"QuantizeLinear", "DequantizeLinear", "MatMulInteger", "QLinearMatMul", "DynamicQuantizeLinear"}):
        raise RuntimeError("No quantized operators were produced")
    metadata = {"architecture": "facelivtv2_m", "checkpoint_sha256": args.checkpoint_sha256.lower(),
                "source_commit": commit, "quantization": "int8-" + method, "evaluation_only": "true"}
    set_metadata(int8, metadata)
    int_session = session(int8, args.threads)
    x = np.random.default_rng(123).uniform(-1, 1, (10, 3, 112, 112)).astype(np.float32)
    left = normalized_outputs(run(fp_session, x), 10)
    right = normalized_outputs(run(int_session, x), 10)
    drift = np.sum(left * right, axis=1)
    # Numerical smoke test, not a person matching/verification benchmark.
    results = {"architecture": "facelivtv2_m", "precision": "int8-" + method, "evaluation_only": True,
               "source_commit": commit, "checkpoint_sha256": args.checkpoint_sha256.lower(),
               "fp32_sha256": sha256(fp32), "int8_sha256": sha256(int8),
               "synthetic_output_cosine_min": float(drift.min()), "synthetic_output_cosine_mean": float(drift.mean()),
               "fp32": benchmark(fp32, args.threads, args.runs), "int8": benchmark(int8, args.threads, args.runs)}
    if args.baseline:
        results["baseline"] = benchmark(args.baseline, args.threads, args.runs)
    (args.out / "benchmark.json").write_text(json.dumps(results, indent=2), encoding="utf-8")
    print(json.dumps(results, indent=2))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, required=True)
    parser.add_argument("--source-commit", required=True)
    parser.add_argument("--checkpoint", type=Path, required=True)
    parser.add_argument("--checkpoint-sha256", required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--calibration", type=Path, help="Optional representative NCHW float32 .npy; enables static QDQ INT8")
    parser.add_argument("--baseline", type=Path, help="Optional existing local 112x112 ONNX model; speed only")
    parser.add_argument("--threads", type=int, default=3)
    parser.add_argument("--runs", type=int, default=15)
    parser.add_argument("--reduce-range", action="store_true")
    parser.add_argument("--no-reparameterize", action="store_true")
    parser.add_argument("--export-only", action="store_true", help="Build pinned FP32 and dynamic-linear INT8 runtime graphs")
    export_model(parser.parse_args())


if __name__ == "__main__":
    main()
