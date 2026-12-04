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
FACE_CLUSTER_SIMILARITY=0.16
FACE_CLUSTER_PAIR_SIMILARITY=0.16
FACE_CLUSTER_CONFLICT_SIMILARITY=0.35
FACE_PERSON_SIMILARITY=0.28
FACE_MATCH_SIMILARITY=0.32
FACE_SEARCH_SCAN_LIMIT=100000
FACE_BACKGROUND_GAP_MS=100
FACE_ACTIVE_BACKGROUND_GAP_MS=0
FACE_MODEL_SCAN_TIMEOUT_MS=60000
IMAGE_UPLOAD_MAX_BYTES=921600
IMAGE_UPLOAD_MAX_WIDTH=1920
IMAGE_UPLOAD_MAX_HEIGHT=1920
```

If `IMAGE_MODEL_URL` is missing or the health check fails, face indexing/search is disabled. There is no NestJS CPU fallback.

For background indexing, Nest first calls the image-model URL endpoint so the image-model downloads the gallery thumbnail directly. This avoids routing every image through Nest RAM/network. The worker remains serialized by default; recently opened Face Filter galleries use the shorter active gap so big galleries progress faster without multiplying model memory.

Unique-face grouping uses cosine similarity. Lower values merge people more; higher values split people more. Old `FACE_CLUSTER_DISTANCE` / `FACE_MATCH_DISTANCE` env vars are still accepted, but similarity vars are preferred.

## Manual reindex cooldown and worker tuning

Set FACE_REINDEX_COOLDOWN_MINUTES in the backend environment (1, 30, 60, or 1440 for a day; 0 disables cooldown). This overrides legacy FACE_REINDEX_COOLDOWN_HOURS. Restart the backend after editing. The owner dashboard uses the server policy and progress endpoint. Manual reindexing is queued and prioritized; an allowed restart waits for the current scan before resetting derived face data. Use MODEL_PRECISION=fp32 in the CPU-only model service. See image-model/README.md for other options.
