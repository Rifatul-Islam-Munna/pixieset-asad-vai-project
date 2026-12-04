# Imagor provider-selectable object storage

The application uses the same S3-compatible storage operations with three selectable providers: Cloudflare R2, AWS S3, or Bunny Storage. Set the same `STORAGE_PROVIDER` value in the backend and Imagor EasyPanel apps.

## Provider modes

- `r2`: Cloudflare R2 endpoints, `auto` signing region, path-style access.
- `s3`: AWS S3 or another standard S3-compatible endpoint; configure the actual source and result regions. Path-style addressing is the interoperable default.
- `bunny`: regional Bunny S3 endpoints, path-style access, zone name as access key ID, and separate originals/cache zone credentials.

See `backend/.env.example` and `deploy/imagor/.env.example` for the three complete environment blocks. Only one block should be active in each service.

## Browser delivery without a CDN

When Bunny is selected and no CDN is being used, set backend `IMAGOR_URL` to a valid HTTPS hostname that resolves directly to the Imagor VPS. If DNS is in Cloudflare, make this record DNS-only, not proxied. Keep `IMAGOR_INTERNAL_URL` on the private service network. The Imagor VPS then serves cached AVIF responses directly; its outbound bandwidth becomes part of capacity planning.

## Storage and image delivery

1. The browser uploads original files directly to the selected provider using backend-issued presigned S3 URLs.
2. MongoDB keeps durable object keys and original metadata.
3. The backend returns deterministic signed Imagor URLs for gallery images.
4. Imagor reads originals through its S3 loader and writes transformed AVIF results through S3 Result Storage.
5. Optional prewarming (`IMAGOR_CACHE_WARM_ENABLED=true` in the backend) asks the in-container Go worker to warm small/view variants and verify results with S3 HEAD requests. It is disabled by default.
6. Thumbnail, small and view variants are all on-demand by default; uploads create no transformed copies.
7. The backend never copies transformed image bytes; the worker sends only job metadata and object keys.
8. If `S3_RESULT_STORAGE_PUBLIC_URL` is configured in both backend and Imagor, the worker returns permanent URLs for warmed result-cache objects. The backend keeps those URLs in `metadata.imageCache.urls`; MongoDB `url` and `thumbnailUrl` retain the same permanent original reference. Each image uses its confirmed cache URL as soon as available; otherwise it uses its deterministic Imagor URL. If unset, the gallery continues using signed Imagor URLs and Imagor reads the private Result Storage cache.
9. Image deletion removes result objects by key. Optional Cloudflare URL purge is only relevant when public result URLs are configured.

Cache availability is checked per image. A ready image can use its permanent cache URL while other images continue using on-demand Imagor delivery.

## Optional Bunny public cache delivery

`S3_RESULT_STORAGE_PUBLIC_URL` is the HTTPS Pull Zone/custom-domain root for processed Imagor cache objects. Set the exact same value in backend `.env` and Imagor `.env`. Attach the Pull Zone to `S3_RESULT_STORAGE_BUCKET` (the processed-cache zone), never to `S3_LOADER_BUCKET` (the private originals zone). No extra public storage zone, access key, or password is needed. Imagor already has the cache zone's write credentials and the worker derives each permanent public URL from the result object key.

This setting makes warmed processed variants publicly retrievable by URL. Original public delivery is configured separately using backend `STORAGE_PUBLIC_URL`, attached to the originals zone. If `S3_RESULT_STORAGE_PUBLIC_URL` is unset, the cache stays private and gallery delivery uses signed Imagor URLs.

## Bunny deployment

Create two private Bunny Storage zones in the same region and enable S3 compatibility at zone creation:

- Originals zone: `gallerista-originals`
- Processed cache zone: `gallerista-cache`

Configure the backend against the originals zone. Configure Imagor loader with the originals zone's read-only password and Imagor Result Storage with the cache zone's regular password. Bunny's S3 access key ID is the zone name, so each access key ID must equal its configured bucket/zone name.

Use the same regional endpoint for both, for example `https://de-s3.storage.bunnycdn.com`, and set region `de`. Originals may use a public Pull Zone through backend `STORAGE_PUBLIC_URL`. If you want permanent direct cache URLs, attach a Pull Zone to `gallerista-cache` and set its URL as `S3_RESULT_STORAGE_PUBLIC_URL` in both backend and Imagor. No extra public-zone credentials are required. Without it, the worker stores/verifies/deletes cache objects by key and gallery delivery stays on signed Imagor URLs.

The backend intentionally skips CreateBucket, PutBucketCors, public ACL and bucket-policy operations for Bunny. Bunny supplies wildcard CORS at its S3 endpoint. Multipart completion retrieves authoritative ETags through ListParts instead of requiring browsers to expose the ETag header.

Bunny S3 compatibility is in public preview. Test browser single PUT, multipart upload, private reads, Imagor Result Storage writes, HEAD verification and deletion before moving production data.

## Optional PiuPhoto routing

R2 and account-level S3 can keep sharing loader credentials across buckets. Bunny uses zone-specific credentials; if `PIUPHOTO_BACKEND_INTERNAL_URL` is enabled, set the separate `PIUPHOTO_S3_LOADER_*` and `PIUPHOTO_AWS_LOADER_*` values documented in the Imagor env example.

## Runtime and safety

Build the existing Imagor EasyPanel app from `deploy/imagor/Dockerfile`. It runs Imagor and the small cache worker together. Startup validates provider, endpoints, regions and Bunny zone-key names before starting the service.

Keep `IMAGOR_RESULT_STORAGE_PATH_STYLE=digest`; the worker derives the same result object key as Imagor. Do not add blanket expiry to permanent small/view results. The worker removes obsolete variants after rebuilds and removes cache objects when images are deleted.

For Bunny, no Cloudflare account or separate public storage bucket is required. A Bunny Pull Zone is optional: use it only when `S3_RESULT_STORAGE_PUBLIC_URL` is configured for permanent direct cache delivery. Without a Pull Zone, Imagor/VPS serves image responses directly, so VPS network capacity and regional latency should be monitored.

Canonical DB URLs use the original object without expiring S3 query parameters. For Bunny, optional backend `STORAGE_PUBLIC_URL` points to the originals Pull Zone; `S3_RESULT_STORAGE_PUBLIC_URL` points to the separate cache zone. The 30-second background sweep normalizes existing original-backed rows without deleting legacy files.
