import unittest
import numpy as np
from app.scan_batch import PendingFace, effective_model_precision, embed_crops, unique_detection_crops

def candidate(x, score=0.9, value=1):
    return PendingFace(np.array([x, 0, x+20, 20], dtype=np.float32), None, score, np.full((112,112,3), value, dtype=np.uint8))

class FakeRecognition:
    def __init__(self, shape=None, reject_batch=False):
        self.input_shape = shape or ["N", 3, 112, 112]
        self.calls = []
        self.reject_batch = reject_batch

    def get_feat(self, crops):
        self.calls.append(len(crops))
        if self.reject_batch and len(crops) != 1:
            raise RuntimeError("fixed internal reshape")
        result = np.zeros((len(crops), 512), dtype=np.float32)
        for index, crop in enumerate(crops):
            result[index, int(crop[0,0,0])] = 3.0
        return result

class ScanBatchTests(unittest.TestCase):
    def test_cpu_uses_native_fp32_unless_fp16_experiment_explicit(self):
        self.assertEqual(effective_model_precision("fp16"), "fp32")
        self.assertEqual(effective_model_precision("fp32", True), "fp32")
        self.assertEqual(effective_model_precision("fp16", True), "fp16")
        with self.assertRaises(ValueError):
            effective_model_precision("int8")

    def test_near_identical_detections_are_removed_before_recognition(self):
        lower = candidate(0, 0.6)
        higher = candidate(1, 0.99)
        separate = candidate(25, 0.8)
        self.assertEqual([face.score for face in unique_detection_crops([lower, separate, higher])], [0.99, 0.8])

    def test_forty_faces_in_five_bounded_batches_preserve_order_and_normalization(self):
        recognizer = FakeRecognition()
        faces = [candidate(30*i, value=i+1) for i in range(40)]
        results = embed_crops(recognizer, faces, 8)
        self.assertEqual(recognizer.calls, [8]*5)
        self.assertEqual(len(results), 40)
        self.assertEqual([int(np.argmax(face.embedding)) for face in results], list(range(1,41)))
        for face in results:
            self.assertAlmostEqual(float(np.linalg.norm(face.embedding)), 1.0)

    def test_fixed_single_batch_stays_compatible(self):
        recognizer = FakeRecognition([1,3,112,112])
        results = embed_crops(recognizer, [candidate(0), candidate(30)], 8)
        self.assertEqual(recognizer.calls, [1,1])
        self.assertEqual(len(results), 2)

    def test_nominally_dynamic_model_falls_back_once_and_remembers(self):
        recognizer = FakeRecognition(reject_batch=True)
        faces = [candidate(0), candidate(30), candidate(60)]
        self.assertEqual(len(embed_crops(recognizer, faces, 8)), 3)
        self.assertEqual(recognizer.calls, [3,1,1,1])
        self.assertEqual(len(embed_crops(recognizer, faces, 8)), 3)
        self.assertEqual(recognizer.calls, [3,1,1,1,1,1,1])

    def test_fixed_batch_pads_last_batch_without_creating_extra_faces(self):
        recognizer = FakeRecognition([4,3,112,112])
        self.assertEqual(len(embed_crops(recognizer, [candidate(0),candidate(30),candidate(60)], 8)), 3)
        self.assertEqual(recognizer.calls,[4])

if __name__ == "__main__":
    unittest.main()
