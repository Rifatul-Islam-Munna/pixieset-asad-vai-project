"""Bounded face-scan image preparation. Never change Pillow's global bomb limit."""
from __future__ import annotations

import io
from PIL import Image, ImageOps, JpegImagePlugin

# Full-size originals never enter the face detector. The larger allowance is
# ONLY for baseline JPEGs decoded with JPEG shrink-on-load; other codecs and
# progressive JPEGs cannot safely use that allowance.
MAX_BASELINE_JPEG_PIXELS = 240_000_000
MAX_SOURCE_SIDE = 32_768
MAX_FULL_DECODE_PIXELS = 40_000_000
MAX_DRAFT_PIXELS = 24_000_000
MAX_WORKING_SIDE = 4096


class ImageSizeRejected(ValueError):
    pass


def _open_source(data: bytes):
    try:
        return Image.open(io.BytesIO(data)), False
    except Image.DecompressionBombError as exc:
        # Only inspect a JPEG header here, not its pixels. The direct JPEG
        # reader avoids the generic open guard solely for the bounded,
        # shrink-on-load path checked below. No global limit is disabled.
        if not data.startswith(b"\xff\xd8\xff"):
            raise ImageSizeRejected("Image exceeds the safe decoded pixel limit") from exc
        try:
            return JpegImagePlugin.JpegImageFile(io.BytesIO(data)), True
        except (OSError, SyntaxError, ValueError) as invalid:
            raise ImageSizeRejected("Oversized JPEG header is invalid") from invalid


def prepare_face_image(data: bytes, max_image_side: int) -> tuple[Image.Image, int, int]:
    """Return an oriented bounded RGB image plus full oriented dimensions."""
    side = max(1, min(int(max_image_side), MAX_WORKING_SIDE))
    source, oversized = _open_source(data)
    with source:
        width, height = source.size
        pixels = width * height
        if min(width, height) <= 0 or max(width, height) > MAX_SOURCE_SIDE:
            raise ImageSizeRejected("Image dimensions exceed the safe source limit")
        baseline_jpeg = (
            source.format == "JPEG"
            and not source.info.get("progressive")
            and not source.info.get("progression")
        )
        if oversized or pixels > MAX_FULL_DECODE_PIXELS:
            if not baseline_jpeg or pixels > MAX_BASELINE_JPEG_PIXELS:
                raise ImageSizeRejected("Image requires a resized preview before face indexing")
        orientation = source.getexif().get(274, 1)
        original_width, original_height = (height, width) if orientation in (5, 6, 7, 8) else (width, height)
        if source.format == "JPEG" and max(width, height) > side:
            ratio = min(1.0, side / max(width, height))
            source.draft("RGB", (max(1, int(width * ratio)), max(1, int(height * ratio))))
        # Verify the decoder really selected a bounded draft BEFORE load(),
        # exif_transpose() or convert() can allocate the decoded pixel buffer.
        if source.width * source.height > (MAX_DRAFT_PIXELS if baseline_jpeg else MAX_FULL_DECODE_PIXELS):
            raise ImageSizeRejected("Image could not be reduced safely before decoding")
        if oversized and source.width * source.height >= pixels:
            raise ImageSizeRejected("Oversized JPEG must use reduced decoding")
        image = ImageOps.exif_transpose(source)
        image.thumbnail((side, side), Image.Resampling.LANCZOS)
        return image.convert("RGB"), original_width, original_height
