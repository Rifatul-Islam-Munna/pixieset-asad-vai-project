import os
import unittest
from pathlib import Path

import numpy as np
import onnxruntime as ort

from app.recognition_model import (
    FACELIVTV2_EMBEDDING_VERSION,
    FACELIVTV2_INT8_EMBEDDING_VERSION,
    FaceLiVTv2Recognition,
    preprocess_facelivtv2,
    selected_model_version,
    selected_model_precision,
)


class RecognitionModelTests(unittest.TestCase):
    def test_model_names_are_explicit_and_do_not_alias(self):
        self.assertEqual(selected_model_version("buffalo_s"), "buffalo_s")
        self.assertEqual(selected_model_version("facelivtv2_m"), FACELIVTV2_EMBEDDING_VERSION)
        with self.assertRaises(ValueError):
            selected_model_version("unknown")

    def test_int8_precision_is_explicit_and_model_specific(self):
        self.assertEqual(selected_model_precision("facelivtv2_m", "int8"), "int8")
        self.assertEqual(selected_model_precision("facelivtv2_m", "fp32"), "fp32")
        self.assertEqual(selected_model_version("facelivtv2_m", "int8"), FACELIVTV2_INT8_EMBEDDING_VERSION)
        self.assertNotEqual(FACELIVTV2_EMBEDDING_VERSION, FACELIVTV2_INT8_EMBEDDING_VERSION)
        with self.assertRaises(ValueError):
            selected_model_precision("buffalo_s", "int8")
        with self.assertRaises(ValueError):
            selected_model_precision("facelivtv2_m", "fp16", True)

    def test_rgb_preprocessing_matches_upstream_channel_order_and_scale(self):
        crop = np.zeros((112, 112, 3), dtype=np.uint8)
        crop[:, :, 0] = 255
        crop[:, :, 1] = 127
        actual = preprocess_facelivtv2([crop, crop])
        self.assertEqual(actual.shape, (2, 3, 112, 112))
        self.assertEqual(actual.dtype, np.float32)
        np.testing.assert_allclose(actual[0, :, 0, 0], [-1, 127 / 127.5 - 1, 1], atol=1e-7)
        with self.assertRaises(ValueError):
            preprocess_facelivtv2([np.zeros((111, 112, 3), dtype=np.uint8)])

    def test_missing_model_fails_instead_of_falling_back(self):
        with self.assertRaisesRegex(RuntimeError, "ONNX is missing"):
            FaceLiVTv2Recognition(Path("missing-model-do-not-create.onnx"), ort.SessionOptions())

    @unittest.skipUnless(os.getenv("FACELIVTV2_TEST_ONNX"), "pinned FP32 graph not supplied")
    def test_real_pinned_graph_batch_1_8_10(self):
        options = ort.SessionOptions()
        options.intra_op_num_threads = 3
        options.inter_op_num_threads = 1
        recognizer = FaceLiVTv2Recognition(os.environ["FACELIVTV2_TEST_ONNX"], options)
        crops = list(np.random.default_rng(3).integers(0, 256, (10, 112, 112, 3), dtype=np.uint8))
        single = recognizer.get_feat(crops[:1])
        for batch in (8, 10):
            output = recognizer.get_feat(crops[:batch])
            self.assertEqual(output.shape, (batch, 512))
            np.testing.assert_allclose(output[0], single[0], rtol=1e-3, atol=1e-4)


    @unittest.skipUnless(os.getenv("FACELIVTV2_TEST_ONNX") and os.getenv("FACELIVTV2_TEST_INT8_ONNX"), "both pinned runtime graphs required")
    def test_real_int8_graph_and_precision_mismatch(self):
        options = ort.SessionOptions()
        options.intra_op_num_threads = 3
        options.inter_op_num_threads = 1
        fp32 = FaceLiVTv2Recognition(os.environ["FACELIVTV2_TEST_ONNX"], options)
        int8 = FaceLiVTv2Recognition(os.environ["FACELIVTV2_TEST_INT8_ONNX"], options, "int8")
        self.assertEqual(int8.embedding_version, FACELIVTV2_INT8_EMBEDDING_VERSION)
        with self.assertRaisesRegex(RuntimeError, "fingerprint"):
            FaceLiVTv2Recognition(os.environ["FACELIVTV2_TEST_ONNX"], options, "int8")
        with self.assertRaisesRegex(RuntimeError, "fingerprint"):
            FaceLiVTv2Recognition(os.environ["FACELIVTV2_TEST_INT8_ONNX"], options, "fp32")
        crops = list(np.random.default_rng(31).integers(0, 256, (10, 112, 112, 3), dtype=np.uint8))
        for n in (1, 8, 10):
            left, right = fp32.get_feat(crops[:n]), int8.get_feat(crops[:n])
            self.assertEqual(right.shape, (n, 512))
            cosine = (left * right).sum(axis=1) / (np.linalg.norm(left, axis=1) * np.linalg.norm(right, axis=1))
            self.assertTrue(np.all(cosine >= .98), cosine)


if __name__ == "__main__":
    unittest.main()
