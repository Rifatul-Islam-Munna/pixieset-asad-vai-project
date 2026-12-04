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
FACE_MATCH_SIMILARITY=0.60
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

The public face panel displays quality-filtered groups after their first indexed photo (FACE_SIDEBAR_MIN_PHOTOS=1); use 2 to show only repeated-photo groups. It refreshes when scanned-photo progress changes and uses newest-first, collection-scoped cursor pages of at most 128 groups (default 96). Older Qdrant-only galleries get a bounded compatibility preview; if limited, manually reindex that gallery to rebuild pageable group rows. No existing vector or photo needs to be deleted just to change the display setting.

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
