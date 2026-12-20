import io
import unittest
from unittest.mock import patch

from PIL import Image
from app.image_decode import ImageSizeRejected, prepare_face_image


def encoded(fmt="JPEG", size=(1200, 900), **options):
    with Image.new("RGB", size, (100, 150, 200)) as image:
        output = io.BytesIO()
        image.save(output, format=fmt, **options)
        return output.getvalue()


class FaceImageDecodeTests(unittest.TestCase):
    def test_regular_image_is_bounded_and_keeps_dimensions(self):
        image, width, height = prepare_face_image(encoded("PNG"), 300)
        self.assertEqual((width, height), (1200, 900))
        self.assertEqual(image.size, (300, 225))
        self.assertEqual(image.mode, "RGB")

    def test_exif_rotation_keeps_oriented_original_coordinates(self):
        exif = Image.Exif()
        exif[274] = 6
        image, width, height = prepare_face_image(encoded(exif=exif), 300)
        self.assertEqual((width, height), (900, 1200))
        self.assertEqual(image.size, (225, 300))

    def test_oversized_baseline_jpeg_can_use_reduced_decode_without_disabling_guard(self):
        data = encoded()
        # Simulate Pillow rejecting a real-size original, without allocating
        # a 200+ megapixel test image on the developer machine.
        with patch.object(Image, "MAX_IMAGE_PIXELS", 100_000):
            with self.assertRaises(Image.DecompressionBombError):
                Image.open(io.BytesIO(data))
            image, width, height = prepare_face_image(data, 300)
            self.assertEqual((width, height), (1200, 900))
            self.assertEqual(image.size, (300, 225))
            self.assertEqual(Image.MAX_IMAGE_PIXELS, 100_000)

    def test_oversized_non_jpeg_preserves_pillow_protection(self):
        data = encoded("PNG")
        with patch.object(Image, "MAX_IMAGE_PIXELS", 100_000):
            with self.assertRaises(ImageSizeRejected):
                prepare_face_image(data, 300)

    def test_oversized_progressive_jpeg_requires_preview(self):
        data = encoded(progressive=True)
        with patch.object(Image, "MAX_IMAGE_PIXELS", 100_000):
            with self.assertRaises(ImageSizeRejected):
                prepare_face_image(data, 300)

    def test_absolute_source_limit_is_enforced_before_decode(self):
        data = encoded()
        with patch.object(Image, "MAX_IMAGE_PIXELS", 100_000):
            with patch("app.image_decode.MAX_BASELINE_JPEG_PIXELS", 900_000):
                with self.assertRaises(ImageSizeRejected):
                    prepare_face_image(data, 300)

    def test_reduced_buffer_limit_is_enforced(self):
        data = encoded()
        with patch("app.image_decode.MAX_DRAFT_PIXELS", 10_000):
            with self.assertRaises(ImageSizeRejected):
                prepare_face_image(data, 300)


if __name__ == "__main__":
    unittest.main()
