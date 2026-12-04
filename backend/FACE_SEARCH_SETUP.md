# Face Search Setup

NestJS does not run local face-api detection anymore. It sends images to the
Python `image-model` service, then stores 512-dim InsightFace vectors in Qdrant.

Run Qdrant locally:

```powershell
docker run -p 6333:6333 -v qdrant_storage:/qdrant/storage qdrant/qdrant
```

Add env:

```env
QDRANT_URL=http://localhost:6333
QDRANT_API_KEY=
IMAGE_MODEL_URL=http://127.0.0.1:8010
IMAGE_MODEL_API_KEY=change-this-to-a-long-random-secret
IMAGE_MODEL_QDRANT_COLLECTION=album_faces_insightface
FACE_CLUSTER_SIMILARITY=0.60
FACE_CLUSTER_PAIR_SIMILARITY=0.55
FACE_CLUSTER_CONFLICT_SIMILARITY=0.80
FACE_PERSON_SIMILARITY=0.58
FACE_MATCH_SIMILARITY=0.68
FACE_MATCH_MIN_SIMILARITY=0.68
FACE_SEARCH_SCAN_LIMIT=100000
FACE_BACKGROUND_GAP_MS=100
FACE_ACTIVE_BACKGROUND_GAP_MS=0
FACE_MODEL_SCAN_TIMEOUT_MS=180000
IMAGE_UPLOAD_MAX_BYTES=921600
IMAGE_UPLOAD_MAX_WIDTH=1920
IMAGE_UPLOAD_MAX_HEIGHT=1920
```

If `IMAGE_MODEL_URL` is missing or the health check fails, face indexing/search is disabled. There is no NestJS CPU fallback.

For background indexing, Nest first calls the image-model URL endpoint so the image-model downloads the configured full-frame gallery derivative directly. This avoids routing every image through Nest RAM/network. The worker remains serialized by default; recently opened Face Filter galleries use the shorter active gap so big galleries progress faster without multiplying model memory.

Unique-face grouping uses cosine similarity. Lower values merge people more; higher values split people more. Old `FACE_CLUSTER_DISTANCE` / `FACE_MATCH_DISTANCE` env vars are still accepted, but similarity vars are preferred.

## Manual reindex cooldown and worker tuning

Set FACE_REINDEX_COOLDOWN_MINUTES in the backend environment (1, 30, 60, or 1440 for a day; 0 disables cooldown). This overrides legacy FACE_REINDEX_COOLDOWN_HOURS. Restart the backend after editing. The owner dashboard uses the server policy and progress endpoint. Manual reindexing is queued and prioritized; an allowed restart waits for the current scan before resetting derived face data. Use MODEL_PRECISION=fp32 in the CPU-only model service. See image-model/README.md for other options.

## Incremental faces and Qdrant capacity

The public face panel requires at least two distinct indexed photos (FACE_SIDEBAR_MIN_PHOTOS=2, minimum 2). It refreshes as progress changes and sorts the whole collection by distinct photo count descending before cursor pagination (default 96 groups per page). Older Qdrant-only galleries get a bounded compatibility preview; if limited, manually reindex that gallery to rebuild pageable group rows. No existing vector or photo needs to be deleted just to change the display setting.

Qdrant writes are limited to 128 points per request. Stable IDs are scoped to the collection/photo/face slot and reindex cleanup must succeed before new points are written. New collections use full-precision 512-dimensional cosine vectors with on_disk=true, on_disk_payload=true, and one optimizer task per shard. Existing collections are not automatically migrated. Payload indexes for collectionId, imageId, personId and identityKey keep scoped lookups efficient. Exact search remains the default, with bounded 512-point pages; optional approximate searches have a configurable request ceiling.

For existing indexes, first take a Qdrant snapshot, check disk space and schedule a maintenance window. In the private Qdrant dashboard API console, inspect GET /collections/album_faces_insightface. If the vectors are not on disk, apply the following patch (replace the collection name if configured differently):

```http
PATCH /collections/album_faces_insightface
```

```json
{
  "vectors": { "": { "on_disk": true } },
  "params": { "on_disk_payload": true },
  "optimizers_config": { "max_optimization_threads": 1 }
}
```

The empty vector name refers to the existing unnamed 512-dimensional vector. This is an in-place storage change, not a model or similarity change. Qdrant may rewrite segments and temporarily consume extra disk/CPU. Keep the HNSW index cached unless memory measurements show a need to move it to disk as well. Do not apply a quantization or datatype change without validating quality. Wait until collection optimization completes, inspect GET /collections/album_faces_insightface again, and monitor Qdrant disk and RAM. Store Qdrant data on a persistent local SSD volume mounted at /qdrant/storage. Keep Qdrant private/authenticated and back up snapshots separately.

Sizing example: 1,000 galleries x 100 photos x 30-50 accepted faces = 3-5 million points. Raw float32 vectors alone take 6.14-10.24 GB (decimal), before metadata, graph, payload indexes, WAL, snapshots and temporary optimization space. Plan an initial dedicated 30-50 GB SSD volume, check actual usage on representative galleries, and expand before it fills. This is a planning allowance, not a verified capacity guarantee. On-disk vectors reduce RAM pressure but do not impose a disk quota, and read speed depends on SSD and available page cache. See https://qdrant.tech/documentation/capacity-planning/ and https://qdrant.tech/documentation/manage-data/storage/.
\nManual reindex jobs rotate by their persisted last-served time, allowing a newly queued gallery to start without waiting for an older large gallery to finish. Only one photo is scanned at a time. The progress counter is collection-specific; compare the collection ID in the owner dashboard URL to the collection ID in worker logs when diagnosing a queued gallery. An indexed photo's progress is counted only after its database write succeeds.

## Restart cancellation

An accepted reindex request creates a new durable run ID and sets that gallery to preparing. The designated worker checks the active run every 500 ms while scanning and before persistence. A replacement request cancels that gallery's in-flight inference HTTP call and sends a request-specific cancellation signal to the image-model service. The model checks cancellation between source reads, detector passes and recognition batches. A native ONNX call or an already-issued database write must reach its safe boundary; the worker then performs the strict collection-scoped vector and group cleanup before launching the new run. A cancelled scan does not count as a failed photo. Other galleries are not cancelled. Keep exactly one designated background worker across the deployment; this implementation relies on that serialized cleanup/commit lane.

FACE_REINDEX_COOLDOWN_MINUTES remains the request policy; set 0 to allow immediate repeated manual restarts. Deploy image-model and backend together for cooperative model-side cancellation.

The sidebar quality settings are deliberately separate from detection. Old points without quality metadata are hidden until reindexing. New groups prefer a representative that passes the sidebar quality checks. The public search acceptance floor is 0.68 cosine, including deployments that previously configured 0.60. This is a conservative starting value, not a calibrated accuracy guarantee; stricter acceptance can omit genuine results. No model weights or index format are changed, and only affected galleries need manual reindexing to refresh their representatives.
