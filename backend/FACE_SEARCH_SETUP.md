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

For background indexing, Nest first calls the image-model URL endpoint so the image-model downloads the configured full-frame gallery derivative directly. This avoids routing every image through Nest RAM/network. The worker remains serialized by default; recently opened Face Filter galleries use the shorter active gap. Set FACE_BACKGROUND_INFERENCE_CONCURRENCY=2 to overlap two complete photo inference requests in a bounded window. The grouping and persistence lane remains serialized, in selection order. Both results retain their own cancellation/revision fences. A new reindex preparation waits until the previous window settles.

Unique-face grouping uses cosine similarity. Lower values merge people more; higher values split people more. Old `FACE_CLUSTER_DISTANCE` / `FACE_MATCH_DISTANCE` env vars are still accepted, but similarity vars are preferred.

## Manual reindex cooldown and worker tuning

For a two-core image-model budget, a throughput test can use
WORKER_COUNT=2, ORT_NUM_THREADS=1, FACE_REQUEST_CONCURRENCY=2 on the
image-model, and FACE_BACKGROUND_INFERENCE_CONCURRENCY=2 plus
FACE_BACKGROUND_BATCH_SIZE=8 on Nest. Keep the service's hard CPU quota
at 2 cores (or 1.5 for a tighter limit). These are starting points, not
measured speed guarantees. Full-photo windows are separate from the
recognition crop batch size. The model health response reports actual
worker/thread counts and instantaneous busy workers; backend window logs
report elapsed time and photo count, and per-photo logs include
commitWaitMs. If throughput does not improve, compare one worker with
two ORT threads versus two workers with one thread each. Memory use
may rise with a second model copy. Keep the image quality and matching
settings unchanged. Changing these concurrency settings alone does not
require reindexing.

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
\nManual reindex jobs rotate by their persisted last-served time, allowing a newly queued gallery to start without waiting for an older large gallery to finish. One photo is scanned at a time by default; optional bounded inference windows scan up to three, without concurrent centroid commits. The progress counter is collection-specific; compare the collection ID in the owner dashboard URL to the collection ID in worker logs when diagnosing a queued gallery. An indexed photo's progress is counted only after its database write succeeds.

## Restart cancellation

An accepted reindex request creates a new durable run ID and sets that gallery to preparing. The designated worker checks the active run every 500 ms while scanning and before persistence. A replacement request cancels that gallery's in-flight inference HTTP call and sends a request-specific cancellation signal to the image-model service. The model checks cancellation between source reads, detector passes and recognition batches. A native ONNX call or an already-issued database write must reach its safe boundary; the worker then performs the strict collection-scoped vector and group cleanup before launching the new run. A cancelled scan does not count as a failed photo. Other galleries are not cancelled. Keep exactly one designated background worker across the deployment; this implementation relies on that serialized cleanup/commit lane.

FACE_REINDEX_COOLDOWN_MINUTES remains the request policy; set 0 to allow immediate repeated manual restarts. Deploy image-model and backend together for cooperative model-side cancellation.

The sidebar quality settings are deliberately separate from detection. Old points without quality metadata are hidden until reindexing. New groups prefer a representative that passes the sidebar quality checks. The public search acceptance floor is 0.68 cosine, including deployments that previously configured 0.60. This is a conservative starting value, not a calibrated accuracy guarantee; stricter acceptance can omit genuine results. No model weights or index format are changed, and only affected galleries need manual reindexing to refresh their representatives.

## Recognition model switch

Keep the existing backend settings. Set FACE_MODEL_EXPECTED_NAME to buffalo_s
or facelivtv2_m to match MODEL_NAME in the updated image-model service.
The default remains buffalo_s with FP32. For FaceLiVTv2-M only, select
FACE_MODEL_EXPECTED_PRECISION=fp32 or int8 to match the image-model
MODEL_PRECISION. INT8 uses the pinned experimental dynamic-linear graph,
not the static INT8 variant. Never run different configured background workers against the
same database at the same time. Stop the old worker, restart the selected
model service, check its health, and start the matching backend.

The alternate model gets a separate Qdrant collection (base name plus
__facelivtv2_m_v1 for FP32 or __facelivtv2_m_int8_v1 for INT8) and separate
MongoDB metadata collections. Group vectors remain in the corresponding
Qdrant __groups_v1 collections. The base Qdrant env value stays unchanged. A model or precision change queues a rebuild on
the existing durable worker; the previous model index is not interpreted
as current progress. Switching back also rebuilds the selected namespace.
The original photo objects are not modified. See image-model/README.md
for build options, limitations, and licensing.

Grouping caches are bounded per worker, keyed to the gallery revision,
updated only after successful writes, and refreshed after their TTL.
Oversized galleries/owners fall back to complete projected cursor scans.
Grouping latency still depends on actual database writes and network latency.

## Qdrant-only vectors

Stop old backend workers before deploying this revision. Keep the existing
IMAGE_MODEL_QDRANT_COLLECTION value. For each recognition model, the service
creates a model-specific Qdrant group collection with suffix __groups_v1.
Both collection-person and account-identity centroid vectors live there,
separated by kind and scope. MongoDB retains ordinary group metadata,
names, membership photo IDs, counts, and progress, not embeddings.

The designated worker migrates old Mongo centroid fields in bounded batches
before indexing new photos. It waits for Qdrant persistence and verifies
each vector by read-back before unsetting the corresponding old field.
Migration is resumable after interruption: the verified MongoDB unset is
the durable checkpoint. Within a running worker an indexed _id keyset cursor
avoids repeatedly scanning cleared records. The worker reports verified
Qdrant writes, actual MongoDB modifiedCount, confirmed-cleared counts and a
remaining estimate (counted once per store). All registered stores are
checked again before declaring "Legacy MongoDB centroid migration complete".
A partial/no-progress cleanup does not advance the cursor. One corrective
pass is allowed for legacy fields reintroduced behind a checkpoint; persistent
rewrites consume the bounded retry budget instead of triggering endless
reuploads. Storage failures retry with increasing delays; after five consecutive failed attempts the
migration and new face indexing pause, leaving the ordinary API available.
Check Qdrant/MongoDB and ensure no older worker is still writing legacy
centroids, then restart the backend to resume. Invalid vectors and failed
Qdrant verification never cause the corresponding MongoDB values to be
discarded. No same-model reindex is required merely to move the old vectors.

After migration, normal metadata writes cannot persist a centroid field.
Cold grouping uses batched exact Qdrant nearest-group queries and loads only
candidate metadata from MongoDB; complete small snapshots use a bounded RAM
cache. The old thresholds, runner-up margin and one-group-per-photo
exclusions remain active. Missing/orphaned Qdrant candidates trigger a bounded
metadata-backed fallback; only scoped, valid vector data is eligible.
Collection rebuild removes its current model's local group vectors and raw
face vectors. Actual photo/collection deletion retains the previous
best-effort cleanup semantics across model namespaces. Shared account
identity records are retained as before. Legacy MongoDB backups/snapshots
are not changed by this migration.

Selected-card search checks the selected crop and can additionally use a
compatible centroid for that group's own members. It verifies scores and
requires the member to remain within the configured margin of the primary
threshold against the selected reference. It does not blindly include every
stored group member. Indexed group counts remain candidate counts; the selected
card and gallery show the actual verified result count. Active selection is
refreshed as indexing advances, with throttling and reindex invalidation.


## Sidebar visibility tuning

FACE_SIDEBAR_MIN_VISIBLE accepts the full fractional range 0 to 1 (default
0.98); the backend no longer imposes a 0.90 floor. This controls eligibility
of existing, measured sidebar representatives, not similarity or detection.
Restart the backend to apply the changed environment. Other preview quality
checks remain in force. FACE_QUALITY_MIN_VISIBLE in the image-model is a
separate detection-time in-frame bounding-box threshold (default 0.90).
Faces rejected by that earlier gate have no indexed embeddings to recover
by lowering the sidebar setting. If the detector threshold is changed,
restart the image-model and reindex only the affected galleries to recover
eligible detections. Visibility here measures the fraction of the bounding
rectangle within the image, not actual facial occlusion.


## Verified sidebar counts and corroborated recovery

Mongo group membership is only a candidate count. The worker persists
representativeReferenceVersion, representativeFaceQuality, verifiedPhotoCount,
verifiedCountRevision, verifiedCountReference and verifiedMatches (image IDs
and scalar scores) on each model-specific Mongo person record. Only metadata
is persisted; embeddings and centroids remain in Qdrant. A durable collection-level queue materializes counts in bounded
batches after indexing completes. A saved job cursor resumes after restart;
existing galleries queue a metadata-only backfill on the first visit, without
re-running image inference. Single-photo groups are skipped by this worker.
Older cards with missing preview metadata are restored immediately by one
bounded Qdrant payload-only retrieve per page, and the metadata is persisted
in one Mongo bulk write. This does not retrieve vectors or run similarity
searches. Cards remain selectable while the count job runs. A model, indexing
revision, photo-count or matching policy change invalidates the saved counts.
Once preview metadata is present, the sidebar reads all cards and saved
counts in one Mongo aggregate with an indexed image lookup, with no Qdrant
queries or recognition. Ordinary gallery feature authorization
and indexing progress are still checked separately. Counts that cannot be
fully verified are omitted rather than fabricated. Qdrant-only legacy galleries
without Mongo person records must use the existing reindex flow to rebuild
metadata. Selecting a card reuses the saved verified matches for the same
reference and current gallery/configuration revision, loading current delivery
metadata from MongoDB. If the snapshot is missing or stale, the selected-face
search falls back to live Qdrant verification.
The progress response includes a sidebarCountsRevision so the client reloads
the page once the worker publishes the completed snapshot.

Selected-group recovery retains direct search and the compatible-centroid
pass. It also checks existing same-group vectors in bounded pages using up
to eight distinct, direct-verified reference photos. Two distinct supporting
references must independently meet the normal matching threshold. A member
below the ordinary selected-crop margin additionally requires a compatible
centroid meeting the threshold; the maximum extended crop margin is 0.12
(and never more than twice FACE_MATCH_MARGIN). Recovered photos never become
new reference anchors. No automatic inclusion of raw group members occurs.
Changing this search policy does not require reindexing. Actual precision
and recall should be evaluated on representative labeled gallery data.
