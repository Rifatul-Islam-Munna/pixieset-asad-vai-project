import hashlib
import tempfile
import unittest
from pathlib import Path

import numpy as np
import onnx
import onnxruntime as ort
from onnx import TensorProto, helper, numpy_helper

from app.model_precision import fp16_model_path


def write_model(path: Path, seed: int = 7) -> None:
    random = np.random.default_rng(seed)
    graph = helper.make_graph(
        [
            helper.make_node("Conv", ["image", "filters"], ["conv"], name="conv"),
            helper.make_node("PRelu", ["conv", "slope"], ["activated"], name="prelu"),
            helper.make_node("GlobalAveragePool", ["activated"], ["pooled"], name="pool"),
            helper.make_node("Flatten", ["pooled"], ["flat"], name="flatten"),
            helper.make_node("Gemm", ["flat", "weights"], ["embedding"], name="gemm"),
        ],
        "face-embedding-precision-check",
        [helper.make_tensor_value_info("image", TensorProto.FLOAT, [1, 3, 8, 8])],
        [helper.make_tensor_value_info("embedding", TensorProto.FLOAT, [1, 512])],
        [
            numpy_helper.from_array(random.normal(size=(4, 3, 3, 3)).astype(np.float32), "filters"),
            numpy_helper.from_array(np.full((4, 1, 1), 0.25, dtype=np.float32), "slope"),
            numpy_helper.from_array(random.normal(size=(4, 512)).astype(np.float32), "weights"),
        ],
    )
    model = helper.make_model(graph, opset_imports=[helper.make_opsetid("", 13)])
    model.ir_version = 10
    onnx.save(model, str(path))


class ModelPrecisionTests(unittest.TestCase):
    def test_fp16_weights_keep_float32_io_and_run_on_cpu(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "recognition.onnx"
            write_model(source)
            original_digest = hashlib.sha256(source.read_bytes()).digest()
            target = fp16_model_path(source)
            converted = onnx.load(str(target))
            self.assertTrue(all(value.data_type == TensorProto.FLOAT16 for value in converted.graph.initializer))
            for value in [*converted.graph.input, *converted.graph.output]:
                self.assertEqual(value.type.tensor_type.elem_type, TensorProto.FLOAT)
            self.assertEqual(hashlib.sha256(source.read_bytes()).digest(), original_digest)

            image = np.random.default_rng(1).normal(size=(1, 3, 8, 8)).astype(np.float32)
            options = ort.SessionOptions()
            options.intra_op_num_threads = 1
            outputs = []
            for path in (source, target):
                session = ort.InferenceSession(str(path), options, providers=["CPUExecutionProvider"])
                outputs.append(session.run(None, {"image": image})[0])
            self.assertEqual(outputs[1].shape, (1, 512))
            self.assertEqual(outputs[1].dtype, np.float32)
            self.assertTrue(np.isfinite(outputs[1]).all())
            left, right = (value.ravel() / np.linalg.norm(value) for value in outputs)
            self.assertGreater(float(np.dot(left, right)), 0.99999)

    def test_cache_reused_and_invalidated_when_source_weights_change(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "recognition.onnx"
            write_model(source)
            first = fp16_model_path(source)
            modified = first.stat().st_mtime_ns
            self.assertEqual(fp16_model_path(source), first)
            self.assertEqual(first.stat().st_mtime_ns, modified)
            write_model(source, seed=8)
            second = fp16_model_path(source)
            self.assertNotEqual(first, second)
            self.assertTrue(first.is_file())
            self.assertTrue(second.is_file())


if __name__ == "__main__":
    unittest.main()
