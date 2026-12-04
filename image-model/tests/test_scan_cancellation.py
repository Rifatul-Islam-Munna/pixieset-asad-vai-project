import unittest
from uuid import uuid4
import numpy as np
from app.scan_cancellation import ScanCancelled, ScanRegistry, ScanRegistryError, check_cancelled
from app.scan_batch import PendingFace, embed_crops

class CancellationTests(unittest.TestCase):
    def test_cancel_only_the_requested_scan(self):
        registry = ScanRegistry()
        first, second = str(uuid4()), str(uuid4())
        with registry.register(first) as a, registry.register(second) as b:
            self.assertTrue(registry.cancel(first))
            with self.assertRaises(ScanCancelled):
                check_cancelled(a)
            check_cancelled(b)
        self.assertEqual(registry.active, {})

    def test_cancel_before_request_arrives(self):
        registry = ScanRegistry(max_pending=2)
        key = str(uuid4())
        self.assertFalse(registry.cancel(key))
        with registry.register(key) as event:
            self.assertTrue(event.is_set())
        for _ in range(10):
            registry.cancel(str(uuid4()))
        self.assertLessEqual(len(registry.pending), 2)

    def test_reject_duplicate_scan_ids_and_release_registry(self):
        registry = ScanRegistry()
        key = str(uuid4())
        with registry.register(key):
            with self.assertRaises(ScanRegistryError):
                with registry.register(key):
                    pass
        with registry.register(key) as event:
            self.assertFalse(event.is_set())
        with self.assertRaises(ScanRegistryError):
            registry.cancel("not-a-uuid")

    def test_cancelled_recognition_does_not_start_another_batch(self):
        registry = ScanRegistry()
        key = str(uuid4())
        with registry.register(key) as event:
            class FakeRecognition:
                input_shape = ["N", 3, 112, 112]
                calls = 0
                def get_feat(self, crops):
                    self.calls += 1
                    event.set()
                    return np.ones((len(crops), 512), dtype=np.float32)
            model = FakeRecognition()
            faces = [PendingFace(np.array([0,0,40,40]), None, .9, np.zeros((112,112,3), dtype=np.uint8)) for _ in range(16)]
            with self.assertRaises(ScanCancelled):
                embed_crops(model, faces, 8, check=lambda: check_cancelled(event))
            self.assertEqual(model.calls, 1)

if __name__ == "__main__":
    unittest.main()
