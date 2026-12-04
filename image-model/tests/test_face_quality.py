import unittest

import numpy as np

from app.face_quality import FaceQuality, detection_geometry, sharpness_score


class FaceQualityTests(unittest.TestCase):
    def setUp(self):
        self.box = np.array([20, 20, 80, 90], dtype=np.float32)
        self.landmarks = np.array([[34, 40], [66, 40], [50, 55], [38, 71], [62, 71]], dtype=np.float32)

    def check(self, box=None, landmarks=None, confidence=.85, width=120, height=120):
        return detection_geometry(self.box if box is None else box,
                                  self.landmarks if landmarks is None else landmarks,
                                  confidence, width, height, 32, .55, .90)

    def test_good_detection_accepted(self):
        box, visible = self.check()
        np.testing.assert_array_equal(box, self.box)
        self.assertEqual(visible, 1)

    def test_tiny_or_low_confidence_rejected(self):
        self.assertIsNone(self.check(box=self.box * .2, landmarks=self.landmarks * .2))
        self.assertIsNone(self.check(confidence=.20))

    def test_truncated_detection_rejected(self):
        offset = np.array([35, 0], dtype=np.float32)
        self.assertIsNone(self.check(box=self.box - np.tile(offset, 2), landmarks=self.landmarks - offset))

    def test_fully_visible_corner_detection_preserved(self):
        offset = np.array([19, 19], dtype=np.float32)
        self.assertIsNotNone(self.check(box=self.box - np.tile(offset, 2), landmarks=self.landmarks - offset))

    def test_invalid_landmarks_rejected(self):
        self.assertIsNone(self.check(landmarks=np.tile(self.landmarks[0], (5, 1))))
        self.assertIsNone(self.check(landmarks=self.landmarks + 100))
        self.assertIsNone(self.check(landmarks=np.full((5, 2), np.nan)))

    def test_flat_crop_has_low_sharpness_and_detail_has_high_sharpness(self):
        flat = np.full((32, 32), 100, dtype=np.uint8)
        checker = (np.indices((32,32)).sum(axis=0) % 2 * 255).astype(np.uint8)
        self.assertEqual(sharpness_score(flat), 0)
        self.assertGreater(sharpness_score(checker), 35)
        self.assertEqual(sharpness_score(np.zeros((2,2))), 0)

    def test_quality_payload_contains_measured_values(self):
        self.assertEqual(FaceQuality(40, .8, 100, .99).payload(), {
            "minPixels": 40, "confidence": .8, "sharpness": 100, "visibleFraction": .99,
        })


if __name__ == "__main__":
    unittest.main()
