# InsightFace Vector API (CPU Docker)

This container exposes one private HTTP endpoint that receives an image and returns a detected face bounding box plus a normalized recognition embedding for every detected face.

- Upload endpoint: `POST /v1/faces`
- Background URL endpoint: `POST /v1/faces/url` (the model fetches the configured full-frame gallery derivative directly; Nest normally does not relay image bytes)
- Health: `GET /health`
- Default host URL: `http://127.0.0.1:8010`
- Auth header: `x-api-key: <API_KEY>`
- Default model: buffalo_s. Optional model: facelivtv2_m (FaceLiVTv2-M FP32 or experimental dynamic-linear INT8). Both share the existing SCRFD detector and have isolated embedding/group namespaces.
- Default precision: CPU-native FP32. A legacy MODEL_PRECISION=fp16 setting is automatically resolved to FP32 unless ALLOW_CPU_FP16=true is explicitly set. ONNX Runtime CPU does not guarantee native FP16 acceleration; conversion may introduce casts, slow inference, and slightly change embeddings.
- Optional FP16 experiments cache converted graphs separately, preserve original weights and summarize clipping warnings. /health reports both requestedModelPrecision and effective modelPrecision.
- Full-frame detection, a full-image mirror pass and normal tile scans remain enabled. Mirrored tile passes are optional and off by default. Near-identical boxes are filtered before embedding; recognition crops are processed in bounded batches (RECOGNITION_BATCH_SIZE=8). Fixed-batch exports use their supported shape.
- The recognition input remains the model's required `112x112` aligned face crop; it is independent of the detector resolution.
- Default detector: `960x960`, normal tiled group scan and full-image mirror pass.
- Low-pressure defaults: one inference worker (no duplicate model RAM), OS nice priority, short CPU yields between scans
- Large queues use the direct URL endpoint plus a shorter Nest background gap; opening Face Filter prioritizes that gallery without increasing inference concurrency
- Recommended collection: `album_faces_insightface`
- Default upload cap: `80 MB` (`MAX_UPLOAD_MB`)

## Deploy

If you deploy the Dockerfile directly in EasyPanel, copy the variables from `image-model/.env.example` into that service's Environment section. In particular, start with `PROCESS_NICE=0`, `SCAN_YIELD_MS=0`, `ORT_NUM_THREADS=3`, `SOURCE_FETCH_TIMEOUT_SECONDS=20`, `WORKER_COUNT=1`, and `FACE_REQUEST_CONCURRENCY=2`. For a shared 8-vCPU / 16 GB VPS, set the service's hard CPU limit to 3 cores and memory limit to 5 GB. Docker Compose enforces this quota; when deploying the Dockerfile directly, configure the same CPU limit in EasyPanel. The Python inference thread budget is capped at three and also respects detected Linux cgroup CPU quotas and process affinity. To try two full photos concurrently, set WORKER_COUNT=2, ORT_NUM_THREADS=1, FACE_REQUEST_CONCURRENCY=2, and backend FACE_BACKGROUND_INFERENCE_CONCURRENCY=2 (FACE_BACKGROUND_BATCH_SIZE=8). Keep a two-core CPU quota in EasyPanel and measure actual photos/sec and memory. /health reports effective ortThreads per worker, cpuBudget, workers, busyWorkers, and requestConcurrency. Two workers load two model copies; the backend still serializes grouping and vector writes. Measure latency and resource usage before increasing concurrency. The Dockerfile deliberately does not use Uvicorn `--limit-concurrency`; heavy face requests are gated inside FastAPI so `/health` remains responsive during indexing.

For Compose deployments:

1. Edit `compose.yaml` and replace `API_KEY: change-this-to-a-long-random-secret`.
2. Run:

```bash
docker compose up -d --build
docker compose logs -f insightface-vector-api
```

The first start downloads the original FP32 model into the named Docker volume. Conversion is performed only if explicitly enabled for an FP16 experiment. It must have outgoing internet access once. Subsequent starts use the persisted files. Compare representative gallery results before switching precision or scan settings. Reindex the affected gallery when changing precision; no automatic mass rebuild is triggered.

## Test locally on the VPS

```bash
curl http://127.0.0.1:8010/health

curl -X POST http://127.0.0.1:8010/v1/faces \
  -H 'x-api-key: replace-with-your-api-key' \
  -F 'file=@/path/to/group-photo.jpg'
```

## Example response

```json
{
  "faceCount": 2,
  "embeddingDimension": 512,
  "image": { "width": 4032, "height": 3024 },
  "faces": [
    {
      "score": 0.97,
      "box": { "x": 121.3, "y": 81.6, "width": 168.1, "height": 168.6 },
      "boxPercent": { "x": 3.0084, "y": 2.6984, "width": 4.1691, "height": 5.5754 },
      "embedding": [0.0123, -0.0481]
    }
  ]
}
```

The real embedding array is usually 512 values. Do not create a Qdrant collection based only on the example. Send one real image to this API, read `embeddingDimension`, then create a new Qdrant collection using that value. Do not mix this collection with existing 128-dimensional face-api vectors.

## Qdrant

Use a new collection, for example `album_faces_insightface`, with cosine distance. For the default recognition packs, the endpoint normally reports 512-dimensional vectors. Reindex all images with the new service.

## NestJS

Set these in NestJS:

```env
IMAGE_MODEL_URL=http://127.0.0.1:8010
IMAGE_MODEL_API_KEY=replace-with-your-api-key
IMAGE_MODEL_QDRANT_COLLECTION=album_faces_insightface
FACE_MODEL_EXPECTED_NAME=buffalo_s
```

Use each returned `embedding` as the Qdrant vector and `boxPercent` as your payload box.

For stricter same-person grouping in NestJS, these env vars are supported:

```env
FACE_CLUSTER_SIMILARITY=0.60
FACE_CLUSTER_PAIR_SIMILARITY=0.55
FACE_CLUSTER_CONFLICT_SIMILARITY=0.80
FACE_PERSON_SIMILARITY=0.58
FACE_GLOBAL_PERSON_SIMILARITY=0.62
FACE_SIDEBAR_DUPLICATE_SIMILARITY=0.72
FACE_SIDEBAR_CONFLICT_DUPLICATE_SIMILARITY=0.95
FACE_MATCH_SIMILARITY=0.68
FACE_MATCH_MIN_SIMILARITY=0.68
FACE_MATCH_MARGIN=0.06
FACE_SEARCH_EXACT=true
FACE_SEARCH_SCAN_LIMIT=100000
FACE_INDEX_USE_THUMBNAIL=false
FACE_BACKGROUND_GAP_MS=100
FACE_ACTIVE_BACKGROUND_GAP_MS=0
FACE_BACKGROUND_SWEEP_GAP_MS=100
FACE_BACKGROUND_BATCH_SIZE=4
FACE_BACKGROUND_BATCH_MAX_MS=20000
FACE_MODEL_SCAN_TIMEOUT_MS=180000
FACE_INDEX_RETRY_DELAY_MS=60000
FACE_REINDEX_COOLDOWN_MINUTES=1440
```

For a one-minute manual cooldown, set FACE_REINDEX_COOLDOWN_MINUTES=1 in the Nest backend environment, then restart the backend. Use 30 for half an hour, 60 for an hour, 1440 for a day, or 0 to disable the cooldown. The minutes variable overrides legacy FACE_REINDEX_COOLDOWN_HOURS. The owner dashboard reads the actual server policy and progress. Manual requests are durable and prioritized. Restarting a running rebuild after cooldown queues preparation after the current scan instead of clearing the index concurrently.

The faster default TILE_MIRROR_SCAN=false skips mirrored tile passes but keeps the normal tile scan and full-image mirror pass. Set true for extra profile-face recovery; measure the tradeoff on representative photos. /health reports the effective precision and batch settings; logs report decode, queue, inference and total scan timing. Actual throughput depends on CPU, image sizes, face count and database latency.

The face selector shows usable groups only after at least two distinct photos are indexed (FACE_SIDEBAR_MIN_PHOTOS=2 in the backend; values below 2 are clamped). Groups are sorted by descending distinct photo count before pagination. Progress changes trigger face-page refreshes. Pages contain up to 96 groups by default (FACE_SIDEBAR_PAGE_SIZE), not all vectors. Changing the display minimum does not require reindexing.

These are conservative starting thresholds, not measured accuracy guarantees. The search threshold is slightly lower than the grouping thresholds to retain more genuine matches without allowing loose identity-group merging. Higher values reduce false matches but can split groups or miss genuine matches. Validate with consented, representative gallery examples before deployment.

Selecting an existing face now searches the actual stored vector within its gallery instead of trusting old group membership. It returns the full-frame gallery images and includes the selected photo. Exact vector search avoids approximate-index misses, while the result window grows as needed up to the configured safety ceiling. A response with `truncated: true` has reached that ceiling.

After updating the backend and model service, use the existing per-gallery face reindex action to rebuild old mixed groups and obtain higher-resolution embeddings. This rebuild changes derived face metadata only; do not delete gallery photos or R2 objects. During a rebuild, the face filter may temporarily be incomplete. Same-model updates do not initiate a mass rebuild. Explicitly switching recognition models does queue rebuilds in the selected model namespace.

### Select buffalo_s or FaceLiVTv2-M

The Dockerfile includes a separate build stage by default (build argument
INCLUDE_FACELIVTV2=true) that downloads the pinned upstream checkpoint, verifies
its SHA-256, exports and validates dynamic-batch FP32 and dynamic-linear INT8
ONNX graphs and copies both graphs and license notices to the runtime image. The existing
buffalo_s detector and recognizer remain available. PyTorch is not installed
in the runtime container. Set the build argument to false for a buffalo_s-only
image; selecting facelivtv2_m then fails at startup rather than silently falling
back. First build requires internet access and extra build time/storage.

To switch, stop the old background worker/backend before starting the new
configuration; do not overlap workers configured for different models. Deploy
both updated services together the first time. Choose matching values:

| Setting | Existing model | FaceLiVTv2-M FP32 | FaceLiVTv2-M INT8 |
|---|---|---|---|
| image-model MODEL_NAME | buffalo_s | facelivtv2_m | facelivtv2_m |
| backend FACE_MODEL_EXPECTED_NAME | buffalo_s | facelivtv2_m | facelivtv2_m |
| image-model MODEL_PRECISION | fp32 | fp32 | int8 |
| backend FACE_MODEL_EXPECTED_PRECISION | fp32 | fp32 | int8 |

Keep IMAGE_MODEL_QDRANT_COLLECTION and all other backend settings unchanged.
Restart the model service, confirm /health reports the chosen model (and
embeddingModelVersion=facelivtv2_m_fp32_b556d40d_v1 for FP32 or
facelivtv2_m_int8_dynamic_b556d40d_v1 for INT8), then start the matching backend.
The three supported model/precision profiles never share
Qdrant vectors or MongoDB group/identity rows. The new model uses the configured
base Qdrant collection name plus __facelivtv2_m_v1, and MongoDB collections
facepersons_facelivtv2_m_v1 and faceidentities_facelivtv2_m_v1. INT8 uses
__facelivtv2_m_int8_v1 and facepersons_facelivtv2_m_int8_v1 /
faceidentities_facelivtv2_m_int8_v1. Each has its own __groups_v1 Qdrant
centroid store. MongoDB contains metadata only. Legacy buffalo_s names remain
unchanged. Profile-specific point IDs and index versions are distinct.

The collection's active-model marker and image index version are shared
scheduler state. A switch in either direction automatically queues a derived
index rebuild as galleries are picked up by the durable indexing worker.
Search and face previews are withheld for a gallery until its active model
has been prepared. Old inactive vectors are kept separate, but are not reused
as a completed index when switching back. The switch is therefore not an
instant rollback without indexing. Original photos are not changed. Actual
photo/collection deletion attempts cleanup in both model namespaces; manual
reindex only clears the active namespace. Budget disk space for both indexes.

The existing matching and quality thresholds remain unchanged. The new
model requires separate accuracy validation and may need threshold calibration.
The local FP32 recognition graph was faster than the previously tested INT8
variants; measure the actual VPS rather than assuming the same ranking.
MODEL_PRECISION=int8 selects the pinned dynamic-linear INT8 graph (MatMul/Gemm
quantization; convolution and SCRFD remain FP32). This graph is experimental,
with a synthetic numerical smoke test but no validated gallery accuracy.
The backend must also select FACE_MODEL_EXPECTED_PRECISION=int8. Switching
precision rebuilds the selected profile just like changing models. FP16 and
static INT8 remain benchmark-only for FaceLiVTv2-M. Batch size 8 or 10
means aligned crops within a scan, not simultaneous full-resolution photos.

See experiments/FACELIVTV2_NOTICE.txt for attribution and model license
information; verify commercial use rights before enabling the model.

## Safety / exposure

The compose file binds `127.0.0.1:8010`, so it is not reachable from the public internet. Keep it this way when NestJS runs on the same VPS. If NestJS is a separate Docker container, put both services in the same Compose network and call `http://insightface-vector-api:8010` instead of exposing port 8010 publicly.

## License

InsightFace's Python code is MIT, but InsightFace's supplied pretrained model packs (including automatic downloads) are stated by InsightFace to be for non-commercial research only. For a commercial product, use a model you have licensed or trained yourself, or obtain a license from InsightFace.

### Face quality controls

These conservative starting thresholds reject weak detections before alignment and recognition, rather than adding blurry or heavily clipped crops to the index:

```env
DETECTION_THRESHOLD=0.55
MIN_FACE_SIZE=32
FACE_QUALITY_MIN_CONFIDENCE=0.55
FACE_QUALITY_MIN_PIXELS=32
FACE_QUALITY_MIN_VISIBLE=0.90
FACE_QUALITY_MIN_SHARPNESS=35
TILE_MIRROR_SCAN=false
```

The effective confidence and size are the larger of the legacy and new quality settings. Size is measured in the decoded working image before any face upscaling. At least 90% of the bounding rectangle must be visible, landmarks must be plausible and within the frame, and the grayscale inner crop must meet a Laplacian-variance threshold on a standardized 32-pixel grid. This is a heuristic, not a guaranteed occlusion detector or a calibrated accuracy score. Tune the thresholds on a representative crowd-photo set; increasing them may exclude genuine but distant faces.

New face vectors carry internal quality metadata. The backend prefers clear representative previews and requires measured clear representatives with FACE_SIDEBAR_MIN_FACE_PIXELS=64, FACE_SIDEBAR_MIN_CONFIDENCE=0.75, FACE_SIDEBAR_MIN_SHARPNESS=70, and FACE_SIDEBAR_MIN_VISIBLE=0.98. The frontend also checks the actual decoded preview resolution. Old blurry vectors lack blur measurements; manually reindex the affected collection after redeploying both services. The index version is intentionally unchanged to avoid mass reindexing existing collections.

The sidebar quality settings are deliberately separate from detection. Old points without quality metadata are hidden until reindexing. New groups prefer a representative that passes the sidebar quality checks. The public search acceptance floor is 0.68 cosine, including deployments that previously configured 0.60. This is a conservative starting value, not a calibrated accuracy guarantee; stricter acceptance can omit genuine results. With the same recognition model, only affected galleries need manual reindexing to refresh their representatives.

## Benchmark on the Linux VPS

The previous Windows CPU measurements are not a production VPS benchmark.
Use the exact built image in a separate short-lived container on the VPS,
outside peak indexing load. Example (replace IMAGE with the deployed image):

    docker run --rm --cpus 3 --memory 5g --entrypoint python IMAGE /app/experiments/benchmark_runtime.py --threads 3 --runs 30 --fp16

The tool reports platform, available CPU instruction flags, ONNX Runtime
version, batch 1/8/10 latency and throughput, plus numerical drift from FP32.
It tests the packaged dynamic-linear INT8 graph and optionally a temporary
FP16 graph, without editing installed models or making database/gallery requests.
The synthetic inputs measure speed and numerical behavior, not recognition
accuracy. Static INT8 requires representative calibration and separate
accuracy testing. FP32 remains the default; the selectable dynamic-linear
INT8 runtime is for evaluation and uses an independent vector namespace.
