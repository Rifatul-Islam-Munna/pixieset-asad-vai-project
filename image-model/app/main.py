from __future__ import annotations

import asyncio
import io
import math
import logging
import os
import secrets
import time
from contextlib import asynccontextmanager
from urllib.parse import urlparse
from urllib.request import Request as UrlRequest, urlopen
from dataclasses import dataclass
from pathlib import Path
from typing import Any

os.environ.setdefault("OMP_NUM_THREADS", "1")
os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")
os.environ.setdefault("MKL_NUM_THREADS", "1")
os.environ.setdefault("ORT_NUM_THREADS", "3")

import cv2
import numpy as np
import onnxruntime as ort
from fastapi import Depends, FastAPI, File, Header, HTTPException, Request, UploadFile, status
from PIL import Image, ImageOps
from pydantic import BaseModel
from insightface.app import FaceAnalysis
from insightface.utils import face_align

from .model_precision import configure_model_precision
from .recognition_model import FACELIVTV2_MODEL, FaceLiVTv2Recognition, selected_model_precision, selected_model_version
from .face_quality import assess_face
from .scan_cancellation import ScanCancelled, ScanRegistry, ScanRegistryError, check_cancelled
from .scan_batch import Candidate, PendingFace, embed_crops, iou, unique_detection_crops


@dataclass(frozen=True)
class Settings:
    model_name: str = os.getenv("MODEL_NAME", "buffalo_s")
    model_root: str = os.getenv("MODEL_ROOT", "/models")
    facelivtv2_path: str = os.getenv("FACELIVTV2_ONNX_PATH", "/opt/face-models/facelivtv2_m.fp32.onnx")
    facelivtv2_int8_path: str = os.getenv("FACELIVTV2_INT8_ONNX_PATH", "/opt/face-models/facelivtv2_m.int8-dynamic-linear.onnx")
    model_precision: str = os.getenv("MODEL_PRECISION", "fp32").strip().lower()
    allow_cpu_fp16: bool = os.getenv("ALLOW_CPU_FP16", "false").lower() in {"1", "true", "yes"}
    recognition_batch_size: int = max(1, min(32, int(os.getenv("RECOGNITION_BATCH_SIZE", "8"))))
    tile_mirror_scan: bool = os.getenv("TILE_MIRROR_SCAN", "false").lower() in {"1", "true", "yes"}
    detection_size: int = int(os.getenv("DETECTION_SIZE", "960"))
    detection_threshold: float = max(float(os.getenv("DETECTION_THRESHOLD", "0.55")), float(os.getenv("FACE_QUALITY_MIN_CONFIDENCE", "0.55")))
    worker_count: int = int(os.getenv("WORKER_COUNT", "1"))
    ort_threads: int = max(1, min(3, int(os.getenv("ORT_NUM_THREADS", "3"))))
    request_concurrency: int = int(os.getenv("FACE_REQUEST_CONCURRENCY", "2"))
    process_nice: int = int(os.getenv("PROCESS_NICE", "0"))
    scan_yield_ms: float = float(os.getenv("SCAN_YIELD_MS", "0"))
    group_scan: bool = os.getenv("GROUP_SCAN", "true").lower() in {"1", "true", "yes"}
    mirror_scan: bool = os.getenv("MIRROR_SCAN", "true").lower() in {"1", "true", "yes"}
    tile_size: int = int(os.getenv("TILE_SIZE", "896"))
    tile_overlap: int = int(os.getenv("TILE_OVERLAP", "320"))
    max_tiles: int = int(os.getenv("MAX_TILES", "48"))
    max_image_side: int = int(os.getenv("MAX_IMAGE_SIDE", "3200"))
    min_face_size: int = max(int(os.getenv("MIN_FACE_SIZE", "32")), int(os.getenv("FACE_QUALITY_MIN_PIXELS", "32")))
    min_face_visible: float = float(os.getenv("FACE_QUALITY_MIN_VISIBLE", "0.90"))
    min_face_sharpness: float = float(os.getenv("FACE_QUALITY_MIN_SHARPNESS", "35"))
    max_upload_mb: int = int(os.getenv("MAX_UPLOAD_MB", "80"))
    source_fetch_timeout_seconds: int = int(os.getenv("SOURCE_FETCH_TIMEOUT_SECONDS", "20"))
    api_key: str = os.getenv("API_KEY", "")


SETTINGS = Settings()
LOGGER = logging.getLogger("uvicorn.error")


face_apps: list[FaceAnalysis] = []
worker_queue: asyncio.Queue[FaceAnalysis] | None = None
request_gate: asyncio.Semaphore | None = None
scan_registry = ScanRegistry()
effective_cpu_budget = 1
effective_ort_threads = 1
effective_request_concurrency = 1



def decode_image(data: bytes) -> tuple[np.ndarray, int, int, float, float]:
    """Read EXIF orientation, return BGR working image and scaling to original pixels."""
    try:
        with Image.open(io.BytesIO(data)) as source:
            image = ImageOps.exif_transpose(source).convert("RGB")
            original_width, original_height = image.size
            rgb = np.asarray(image)
    except Exception as exc:  # Pillow error messages are safe to return as 400.
        raise HTTPException(status_code=400, detail=f"Invalid image file: {exc}") from exc

    bgr = cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR)
    working_height, working_width = bgr.shape[:2]
    biggest_side = max(working_width, working_height)

    if biggest_side > SETTINGS.max_image_side:
        resize_scale = SETTINGS.max_image_side / biggest_side
        working_width = max(1, round(working_width * resize_scale))
        working_height = max(1, round(working_height * resize_scale))
        bgr = cv2.resize(bgr, (working_width, working_height), interpolation=cv2.INTER_AREA)

    scale_x = original_width / bgr.shape[1]
    scale_y = original_height / bgr.shape[0]
    return bgr, original_width, original_height, scale_x, scale_y


def read_faces(
    app: FaceAnalysis,
    image: np.ndarray,
    offset_x: int = 0,
    offset_y: int = 0,
    mirrored: bool = False,
    check=lambda: None,
) -> list[PendingFace]:
    check()
    output: list[PendingFace] = []
    source_width = image.shape[1]
    # FaceAnalysis.get runs recognition separately for every detection, including
    # overlaps and mirrored copies. Detect first, then embed the retained crops.
    boxes, landmarks = app.det_model.detect(image, max_num=0, metric="default")
    check()
    if landmarks is None:
        if len(boxes):
            raise RuntimeError("Face detector did not provide alignment landmarks")
        return output
    recognition = app.models["recognition"]
    for index, row in enumerate(boxes):
        check()
        bbox = np.asarray(row[:4], dtype=np.float32).copy()
        kps = np.asarray(landmarks[index], dtype=np.float32).copy()
        assessed = assess_face(image, bbox, kps, float(row[4]), SETTINGS.min_face_size,
                               SETTINGS.detection_threshold, SETTINGS.min_face_visible,
                               SETTINGS.min_face_sharpness)
        if assessed is None:
            continue
        bbox, quality = assessed
        crop = face_align.norm_crop(image, landmark=kps, image_size=recognition.input_size[0])
        if mirrored:
            x1, x2 = float(bbox[0]), float(bbox[2])
            bbox[0], bbox[2] = source_width - x2, source_width - x1
            kps[:, 0] = source_width - kps[:, 0]
        bbox[[0, 2]] += offset_x
        bbox[[1, 3]] += offset_y
        kps[:, 0] += offset_x
        kps[:, 1] += offset_y
        output.append(PendingFace(bbox, kps, float(row[4]), crop, quality))
    return output


def tile_starts(length: int, tile_size: int, overlap: int) -> list[int]:
    if length <= tile_size:
        return [0]
    stride = max(1, tile_size - overlap)
    starts = list(range(0, max(1, length - tile_size + 1), stride))
    final = length - tile_size
    if starts[-1] != final:
        starts.append(final)
    return starts


def selected_tiles(width: int, height: int) -> list[tuple[int, int, int, int]]:
    tile_width = min(SETTINGS.tile_size, width)
    tile_height = min(SETTINGS.tile_size, height)
    xs = tile_starts(width, tile_width, min(SETTINGS.tile_overlap, tile_width // 2))
    ys = tile_starts(height, tile_height, min(SETTINGS.tile_overlap, tile_height // 2))
    tiles = [(x, y, tile_width, tile_height) for y in ys for x in xs]

    if len(tiles) <= SETTINGS.max_tiles:
        return tiles

    # Preserve a spread across the image instead of processing only the first rows.
    positions = np.linspace(0, len(tiles) - 1, num=SETTINGS.max_tiles, dtype=int)
    return [tiles[index] for index in sorted(set(positions.tolist()))]


def deduplicate(candidates: list[Candidate], check=lambda: None) -> list[Candidate]:
    # Faces found on the full image and overlapping tiles often appear twice.
    unique: list[Candidate] = []
    for candidate in sorted(candidates, key=lambda item: item.score, reverse=True):
        check()
        if any(same_physical_face(candidate, accepted) for accepted in unique):
            continue
        unique.append(candidate)
    return unique


def same_physical_face(left: Candidate, right: Candidate) -> bool:
    if iou(left.bbox, right.bbox) >= 0.45:
        return True

    similarity = float(np.dot(left.embedding, right.embedding))
    if similarity < 0.92:
        return False

    left_center = ((float(left.bbox[0]) + float(left.bbox[2])) / 2, (float(left.bbox[1]) + float(left.bbox[3])) / 2)
    right_center = ((float(right.bbox[0]) + float(right.bbox[2])) / 2, (float(right.bbox[1]) + float(right.bbox[3])) / 2)
    distance = math.hypot(left_center[0] - right_center[0], left_center[1] - right_center[1])
    face_size = max(
        float(left.bbox[2] - left.bbox[0]),
        float(left.bbox[3] - left.bbox[1]),
        float(right.bbox[2] - right.bbox[0]),
        float(right.bbox[3] - right.bbox[1]),
        1.0,
    )
    return distance <= face_size * 0.60


def yield_cpu() -> None:
    if SETTINGS.scan_yield_ms > 0:
        time.sleep(SETTINGS.scan_yield_ms / 1000.0)


def read_with_mirror(app: FaceAnalysis, image: np.ndarray, offset_x: int = 0, offset_y: int = 0, mirror: bool = True, check=lambda: None) -> list[PendingFace]:
    candidates = read_faces(app, image, offset_x=offset_x, offset_y=offset_y, check=check)
    yield_cpu()
    if SETTINGS.mirror_scan and mirror:
        mirrored = cv2.flip(image, 1)
        candidates.extend(read_faces(app, mirrored, offset_x=offset_x, offset_y=offset_y, mirrored=True, check=check))
        yield_cpu()
    return candidates


def analyze_image(app: FaceAnalysis, image: np.ndarray, check=lambda: None) -> list[Candidate]:
    candidates = read_with_mirror(app, image, check=check)
    image_height, image_width = image.shape[:2]

    # A full-image pass catches large faces. Sequential tiles keep small faces visible
    # in large group photos without trying to use more than the VPS can handle.
    if SETTINGS.group_scan and (image_width > SETTINGS.tile_size or image_height > SETTINGS.tile_size):
        for x, y, width, height in selected_tiles(image_width, image_height):
            check()
            tile = image[y : y + height, x : x + width]
            candidates.extend(read_with_mirror(app, tile, offset_x=x, offset_y=y, mirror=SETTINGS.tile_mirror_scan, check=check))

    check()
    detections = unique_detection_crops(candidates)
    def batch_done():
        check()
        yield_cpu()
    check()
    result = deduplicate(embed_crops(app.models["recognition"], detections, SETTINGS.recognition_batch_size, batch_done, check), check)
    check()
    return result


def candidate_response(
    candidate: Candidate,
    original_width: int,
    original_height: int,
    scale_x: float,
    scale_y: float,
) -> dict[str, Any]:
    x1, y1, x2, y2 = candidate.bbox.tolist()
    x1 = max(0.0, min(float(original_width), x1 * scale_x))
    x2 = max(0.0, min(float(original_width), x2 * scale_x))
    y1 = max(0.0, min(float(original_height), y1 * scale_y))
    y2 = max(0.0, min(float(original_height), y2 * scale_y))

    box = {
        "x": round(x1, 2),
        "y": round(y1, 2),
        "width": round(max(0.0, x2 - x1), 2),
        "height": round(max(0.0, y2 - y1), 2),
    }
    box_percent = {
        "x": round((box["x"] / original_width) * 100, 4),
        "y": round((box["y"] / original_height) * 100, 4),
        "width": round((box["width"] / original_width) * 100, 4),
        "height": round((box["height"] / original_height) * 100, 4),
    }

    response: dict[str, Any] = {
        "score": round(candidate.score, 6),
        "box": box,
        "boxPercent": box_percent,
        "embedding": candidate.embedding.astype(float).tolist(),
    }
    if candidate.quality is not None:
        response["quality"] = candidate.quality.payload()
    if candidate.kps is not None:
        response["landmarks"] = [
            {"x": round(float(x) * scale_x, 2), "y": round(float(y) * scale_y, 2)}
            for x, y in candidate.kps[:, :2]
        ]
    return response


class SourceUrlRequest(BaseModel):
    url: str


async def require_api_key(x_api_key: str | None = Header(default=None)) -> None:
    if SETTINGS.api_key and not secrets.compare_digest(x_api_key or "", SETTINGS.api_key):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid API key")


def fetch_source_url(source_url: str, check=lambda: None) -> bytes:
    check()
    parsed = urlparse(source_url)
    if parsed.scheme not in {"http", "https"} or not parsed.hostname:
        raise HTTPException(status_code=400, detail="A valid http(s) image URL is required")
    if parsed.username or parsed.password:
        raise HTTPException(status_code=400, detail="URL credentials are not allowed")

    max_bytes = SETTINGS.max_upload_mb * 1024 * 1024
    request = UrlRequest(
        source_url,
        headers={
            "User-Agent": "gallerista-face-index/1.0",
            "Accept": "image/avif,image/webp,image/*,*/*;q=0.8",
        },
    )
    try:
        with urlopen(
            request,
            timeout=max(2, SETTINGS.source_fetch_timeout_seconds),
        ) as response:
            declared = int(response.headers.get("Content-Length") or 0)
            if declared > max_bytes:
                raise HTTPException(
                    status_code=413,
                    detail=f"Source image exceeds {SETTINGS.max_upload_mb} MB limit",
                )
            chunks = bytearray()
            while len(chunks) <= max_bytes:
                check()
                block = response.read(min(65536, max_bytes + 1 - len(chunks)))
                if not block:
                    break
                chunks.extend(block)
            content = bytes(chunks)
            check()
    except (HTTPException, ScanCancelled):
        raise
    except Exception as exc:
        raise HTTPException(
            status_code=502,
            detail=f"Could not fetch source image: {exc}",
        ) from exc

    if not content:
        raise HTTPException(status_code=400, detail="Source image is empty")
    if len(content) > max_bytes:
        raise HTTPException(
            status_code=413,
            detail=f"Source image exceeds {SETTINGS.max_upload_mb} MB limit",
        )
    return content


async def analyze_content(content: bytes, event=None) -> dict[str, Any]:
    check = lambda: check_cancelled(event)
    check()
    if not content:
        raise HTTPException(status_code=400, detail="Image file is required")
    if len(content) > SETTINGS.max_upload_mb * 1024 * 1024:
        raise HTTPException(
            status_code=413,
            detail=f"Image exceeds {SETTINGS.max_upload_mb} MB limit",
        )

    started = time.perf_counter()
    image, original_width, original_height, scale_x, scale_y = await asyncio.to_thread(decode_image, content)
    decoded = time.perf_counter()
    check()
    if worker_queue is None:
        raise HTTPException(status_code=503, detail="Face model is not ready")

    worker = await acquire_cancellable(worker_queue.get, event)
    inference_started = time.perf_counter()
    try:
        check()
        candidates = await asyncio.to_thread(analyze_image, worker, image, check)
    finally:
        worker_queue.put_nowait(worker)

    check()
    results = [
        candidate_response(candidate, original_width, original_height, scale_x, scale_y)
        for candidate in candidates
    ]
    embedding_dimension = len(results[0]["embedding"]) if results else None
    LOGGER.info("Face scan: %d faces, decode=%.2fs queue=%.2fs inference=%.2fs total=%.2fs", len(results), decoded - started, inference_started - decoded, time.perf_counter() - inference_started, time.perf_counter() - started)
    return {
        "model": SETTINGS.model_name,
        "embeddingModelVersion": selected_model_version(SETTINGS.model_name, selected_model_precision(SETTINGS.model_name, SETTINGS.model_precision, SETTINGS.allow_cpu_fp16)),
        "faceCount": len(results),
        "embeddingDimension": embedding_dimension,
        "image": {"width": original_width, "height": original_height},
        "faces": results,
    }


def available_cpu_budget() -> int:
    # Honor cpuset/CPU affinity and Docker's cgroup quota, not just the host
    # core count. Round fractional quotas up; the OS enforces the hard limit.
    budgets = [3, os.cpu_count() or 1]
    if hasattr(os, "sched_getaffinity"):
        try:
            budgets.append(len(os.sched_getaffinity(0)))
        except OSError:
            pass
    for quota_path, period_path in (
        ("/sys/fs/cgroup/cpu.max", None),
        ("/sys/fs/cgroup/cpu/cpu.cfs_quota_us", "/sys/fs/cgroup/cpu/cpu.cfs_period_us"),
        ("/sys/fs/cgroup/cpu,cpuacct/cpu.cfs_quota_us", "/sys/fs/cgroup/cpu,cpuacct/cpu.cfs_period_us"),
    ):
        try:
            raw = Path(quota_path).read_text().strip()
            if period_path is None:
                quota, period = raw.split()
            else:
                quota, period = raw, Path(period_path).read_text().strip()
            if quota != "max" and int(quota) > 0 and int(period) > 0:
                budgets.append(math.ceil(int(quota) / int(period)))
        except (OSError, ValueError):
            pass
    return max(1, min(budgets))


@asynccontextmanager
async def lifespan(_: FastAPI):
    global face_apps, worker_queue, request_gate
    global effective_cpu_budget, effective_ort_threads, effective_request_concurrency
    precision = selected_model_precision(SETTINGS.model_name, SETTINGS.model_precision, SETTINGS.allow_cpu_fp16)
    model_version = selected_model_version(SETTINGS.model_name, precision)
    LOGGER.info("Recognition model: %s (%s), precision=%s", SETTINGS.model_name, model_version, precision)
    if precision != SETTINGS.model_precision:
        LOGGER.warning("CPU-only inference: using FP32 instead of requested FP16 to avoid CPU casting overhead. Set ALLOW_CPU_FP16=true only for explicit experiments.")
    Path(SETTINGS.model_root).mkdir(parents=True, exist_ok=True)
    try:
        if SETTINGS.process_nice > 0:
            os.nice(SETTINGS.process_nice)
    except (AttributeError, OSError):
        # Nice is available in the Linux container; ignore unsupported hosts.
        pass
    cpu_budget = available_cpu_budget()
    worker_total = max(1, min(cpu_budget, SETTINGS.worker_count))
    # Cap outstanding source downloads/decoded images as well as model copies.
    request_total = max(1, min(2 * worker_total, 16, SETTINGS.request_concurrency))
    effective_cpu_budget = cpu_budget
    effective_ort_threads = min(SETTINGS.ort_threads, max(1, cpu_budget // worker_total))
    effective_request_concurrency = request_total
    LOGGER.info("Face CPU plan: budget=%d workers=%d ortThreadsPerWorker=%d requestConcurrency=%d",
                effective_cpu_budget, worker_total, effective_ort_threads, effective_request_concurrency)
    face_apps = []
    worker_queue = asyncio.Queue(maxsize=worker_total)
    request_gate = asyncio.Semaphore(request_total)
    # Explicit ORT thread pools avoid competing with NestJS and MongoDB.
    # Keep one model copy by default and share a maximum of three inference threads.
    cv2.setNumThreads(1)
    session_options = ort.SessionOptions()
    session_options.intra_op_num_threads = effective_ort_threads
    session_options.inter_op_num_threads = 1
    session_options.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
    session_options.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
    session_options.add_session_config_entry("session.intra_op.allow_spinning", "0")
    session_options.add_session_config_entry("session.inter_op.allow_spinning", "0")
    for _ in range(worker_total):
        app = FaceAnalysis(
            name="buffalo_s",
            root=SETTINGS.model_root,
            allowed_modules=["detection"] if SETTINGS.model_name == FACELIVTV2_MODEL else ["detection", "recognition"],
            providers=["CPUExecutionProvider"],
            sess_options=session_options,
        )
        # FP16 graphs keep FP32 I/O for InsightFace and the vector API. ONNX
        # Runtime promotes unsupported CPU operations to FP32 during execution.
        # INT8 applies to the alternate recognizer's linear layers only.
        # Keep SCRFD detector precision unchanged when selecting FaceLiVTv2.
        configure_model_precision(app, "fp32" if SETTINGS.model_name == FACELIVTV2_MODEL else precision, session_options)
        app.prepare(
            ctx_id=-1,
            det_thresh=SETTINGS.detection_threshold,
            det_size=(SETTINGS.detection_size, SETTINGS.detection_size),
        )
        if SETTINGS.model_name == FACELIVTV2_MODEL:
            model_path = SETTINGS.facelivtv2_int8_path if precision == "int8" else SETTINGS.facelivtv2_path
            app.models["recognition"] = FaceLiVTv2Recognition(model_path, session_options, precision)
        face_apps.append(app)
        worker_queue.put_nowait(app)
    yield
    face_apps = []
    worker_queue = None
    request_gate = None


app = FastAPI(
    title="InsightFace Vector API",
    version="1.0.0",
    lifespan=lifespan,
)


@app.get("/health")
def health() -> dict[str, Any]:
    return {
        "ok": bool(face_apps),
        "model": SETTINGS.model_name,
        "embeddingModelVersion": selected_model_version(SETTINGS.model_name, selected_model_precision(SETTINGS.model_name, SETTINGS.model_precision, SETTINGS.allow_cpu_fp16)),
        "provider": "CPUExecutionProvider",
        "modelPrecision": selected_model_precision(SETTINGS.model_name, SETTINGS.model_precision, SETTINGS.allow_cpu_fp16),
        "recognitionQuantization": "dynamic-linear-int8" if SETTINGS.model_precision == "int8" else selected_model_precision(SETTINGS.model_name, SETTINGS.model_precision, SETTINGS.allow_cpu_fp16),
        "requestedModelPrecision": SETTINGS.model_precision,
        "recognitionBatchSize": SETTINGS.recognition_batch_size,
        "tileMirrorScan": SETTINGS.tile_mirror_scan,
        "modelIoPrecision": "fp32",
        "cpuFp32Fallback": SETTINGS.model_precision == "fp16" and selected_model_precision(SETTINGS.model_name, SETTINGS.model_precision, SETTINGS.allow_cpu_fp16) == "fp32",
        "workers": len(face_apps),
        "ortThreads": effective_ort_threads,
        "requestedOrtThreads": SETTINGS.ort_threads,
        "cpuBudget": effective_cpu_budget,
        "busyWorkers": len(face_apps) - worker_queue.qsize() if worker_queue is not None else 0,
        "requestConcurrency": effective_request_concurrency,
        "requestedRequestConcurrency": SETTINGS.request_concurrency,
        "processNice": SETTINGS.process_nice,
        "scanYieldMs": SETTINGS.scan_yield_ms,
        "groupScan": SETTINGS.group_scan,
        "mirrorScan": SETTINGS.mirror_scan,
        "detectionSize": SETTINGS.detection_size,
        "detectionThreshold": SETTINGS.detection_threshold,
        "minFaceSize": SETTINGS.min_face_size,
        "minFaceVisible": SETTINGS.min_face_visible,
        "minFaceSharpness": SETTINGS.min_face_sharpness,
        "tileSize": SETTINGS.tile_size,
        "tileOverlap": SETTINGS.tile_overlap,
        "maxTiles": SETTINGS.max_tiles,
        "maxUploadMb": SETTINGS.max_upload_mb,
    }


async def acquire_cancellable(acquire, event):
    while True:
        check_cancelled(event)
        try:
            return await asyncio.wait_for(acquire(), timeout=0.15)
        except asyncio.TimeoutError:
            pass


@asynccontextmanager
async def scan_scope(request: Request, scan_id: str | None):
    try:
        with scan_registry.register(scan_id) as event:
            async def watch_disconnect():
                while not event.is_set():
                    if await request.is_disconnected():
                        event.set()
                        break
                    await asyncio.sleep(0.15)
            monitor = asyncio.create_task(watch_disconnect())
            try:
                check_cancelled(event)
                yield event
            finally:
                monitor.cancel()
                await asyncio.gather(monitor, return_exceptions=True)
    except ScanCancelled as exc:
        LOGGER.info("Face scan cancelled")
        raise HTTPException(status_code=409, detail="Face scan cancelled") from exc
    except ScanRegistryError as exc:
        raise HTTPException(status_code=400, detail="Invalid or busy scan ID") from exc


@app.post("/v1/faces/cancel/{scan_id}", dependencies=[Depends(require_api_key)])
async def cancel_face_scan(scan_id: str):
    try:
        return {"cancelled": scan_registry.cancel(scan_id)}
    except ScanRegistryError as exc:
        raise HTTPException(status_code=400, detail="Invalid scan ID") from exc


@app.post("/v1/faces", dependencies=[Depends(require_api_key)])
async def faces(request: Request, file: UploadFile = File(...), x_face_scan_id: str | None = Header(default=None)) -> dict[str, Any]:
    if request_gate is None:
        raise HTTPException(status_code=503, detail="Face model is not ready")
    async with scan_scope(request, x_face_scan_id) as event:
        await acquire_cancellable(request_gate.acquire, event)
        try:
            check_cancelled(event)
            content = await file.read((SETTINGS.max_upload_mb * 1024 * 1024) + 1)
            return await analyze_content(content, event)
        finally:
            request_gate.release()


@app.post("/v1/faces/url", dependencies=[Depends(require_api_key)])
async def faces_from_url(request: Request, payload: SourceUrlRequest, x_face_scan_id: str | None = Header(default=None)) -> dict[str, Any]:
    if request_gate is None:
        raise HTTPException(status_code=503, detail="Face model is not ready")
    request_started = time.perf_counter()
    async with scan_scope(request, x_face_scan_id) as event:
        await acquire_cancellable(request_gate.acquire, event)
        try:
            check = lambda: check_cancelled(event)
            check()
            fetch_started = time.perf_counter()
            content = await asyncio.to_thread(fetch_source_url, payload.url, check)
            fetched = time.perf_counter()
            result = await analyze_content(content, event)
            LOGGER.info("Face URL request: gate=%.2fs sourceFetch=%.2fs bytes=%d total=%.2fs", fetch_started - request_started, fetched - fetch_started, len(content), time.perf_counter() - request_started)
            return result
        finally:
            request_gate.release()
