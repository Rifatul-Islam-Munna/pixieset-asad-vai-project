#!/bin/sh
set -eu

# Backend and Imagor must select the same storage provider.
provider="${STORAGE_PROVIDER:-r2}"
case "$provider" in
  r2)
    case "${S3_LOADER_ENDPOINT:-}" in
      https://*.r2.cloudflarestorage.com|http://*.r2.cloudflarestorage.com) ;;
      *) echo "STORAGE_PROVIDER=r2 requires an R2 S3_LOADER_ENDPOINT" >&2; exit 1 ;;
    esac
    case "${S3_RESULT_STORAGE_ENDPOINT:-}" in
      https://*.r2.cloudflarestorage.com|http://*.r2.cloudflarestorage.com) ;;
      *) echo "STORAGE_PROVIDER=r2 requires an R2 S3_RESULT_STORAGE_ENDPOINT" >&2; exit 1 ;;
    esac
    export AWS_LOADER_REGION="${AWS_LOADER_REGION:-auto}"
    export AWS_RESULT_STORAGE_REGION="${AWS_RESULT_STORAGE_REGION:-auto}"
    export S3_FORCE_PATH_STYLE=1
    ;;
  s3)
    if [ -z "${AWS_LOADER_REGION:-}" ] || [ -z "${AWS_RESULT_STORAGE_REGION:-}" ]; then
      echo "STORAGE_PROVIDER=s3 requires AWS_LOADER_REGION and AWS_RESULT_STORAGE_REGION" >&2
      exit 1
    fi
    if [ "${S3_FORCE_PATH_STYLE:-1}" != "1" ] && [ "${S3_FORCE_PATH_STYLE:-1}" != "true" ]; then
      echo "The Imagor cache worker requires S3_FORCE_PATH_STYLE=1 for S3 storage" >&2
      exit 1
    fi
    export S3_FORCE_PATH_STYLE=1
    ;;
  bunny)
    loader_host="${S3_LOADER_ENDPOINT:-}"
    loader_host="${loader_host#https://}"
    loader_host="${loader_host#http://}"
    loader_host="${loader_host%%/*}"
    result_host="${S3_RESULT_STORAGE_ENDPOINT:-}"
    result_host="${result_host#https://}"
    result_host="${result_host#http://}"
    result_host="${result_host%%/*}"
    case "$loader_host" in
      *-s3.storage.bunnycdn.com) ;;
      *) echo "Bunny requires a regional S3_LOADER_ENDPOINT such as https://de-s3.storage.bunnycdn.com" >&2; exit 1 ;;
    esac
    case "$result_host" in
      *-s3.storage.bunnycdn.com) ;;
      *) echo "Bunny requires a regional S3_RESULT_STORAGE_ENDPOINT" >&2; exit 1 ;;
    esac
    loader_region="${loader_host%-s3.storage.bunnycdn.com}"
    result_region="${result_host%-s3.storage.bunnycdn.com}"
    if [ "$loader_region" != "$result_region" ]; then
      echo "Bunny originals and cache zones must use the same region" >&2
      exit 1
    fi
    if [ "${AWS_LOADER_ACCESS_KEY_ID:-}" != "${S3_LOADER_BUCKET:-}" ]; then
      echo "For Bunny, AWS_LOADER_ACCESS_KEY_ID must equal S3_LOADER_BUCKET" >&2
      exit 1
    fi
    if [ "${AWS_RESULT_STORAGE_ACCESS_KEY_ID:-}" != "${S3_RESULT_STORAGE_BUCKET:-}" ]; then
      echo "For Bunny, AWS_RESULT_STORAGE_ACCESS_KEY_ID must equal S3_RESULT_STORAGE_BUCKET" >&2
      exit 1
    fi
    # S3_RESULT_STORAGE_PUBLIC_URL identifies processed cache delivery.
    # Backend STORAGE_PUBLIC_URL may expose originals through a separate Pull Zone.
    export AWS_LOADER_REGION="$loader_region"
    export AWS_RESULT_STORAGE_REGION="$result_region"
    export S3_FORCE_PATH_STYLE=1
    ;;
  *)
    echo "Unsupported STORAGE_PROVIDER '$provider'. Use r2, s3, or bunny." >&2
    exit 1
    ;;
esac

if [ "${IMAGOR_CACHE_WORKER_ENABLED:-true}" = "true" ]; then
  /usr/local/bin/imagor-cache-worker --validate-config
fi

# Imagor supports AWS_LOADER_* and AWS_RESULT_STORAGE_* credential overrides.
# Expose the loader credentials as the global AWS fallback for builds that use it.
if [ -z "${AWS_ACCESS_KEY_ID:-}" ] && [ -n "${AWS_LOADER_ACCESS_KEY_ID:-}" ]; then
  export AWS_ACCESS_KEY_ID="${AWS_LOADER_ACCESS_KEY_ID}"
fi
if [ -z "${AWS_SECRET_ACCESS_KEY:-}" ] && [ -n "${AWS_LOADER_SECRET_ACCESS_KEY:-}" ]; then
  export AWS_SECRET_ACCESS_KEY="${AWS_LOADER_SECRET_ACCESS_KEY}"
fi
if [ -z "${AWS_REGION:-}" ]; then
  export AWS_REGION="${AWS_LOADER_REGION:-auto}"
fi

# This container is not EC2. Fail quickly instead of waiting for IMDS.
export AWS_EC2_METADATA_DISABLED=true

# PiuPhoto's optional source bucket router.
if [ -n "${PIUPHOTO_BACKEND_INTERNAL_URL:-}" ] && [ -z "${S3_LOADER_BUCKET_ROUTER_CONFIG:-}" ]; then
  export S3_LOADER_BUCKET_ROUTER_CONFIG=/tmp/imagor-bucket-routing.yaml
  /usr/local/bin/imagor-cache-worker --write-router "$S3_LOADER_BUCKET_ROUTER_CONFIG"
fi

/usr/local/bin/imagor &
imagor_pid=$!

/usr/local/bin/imagor-cache-worker &
worker_pid=$!

shutdown() {
  kill -TERM "$worker_pid" 2>/dev/null || true
  kill -TERM "$imagor_pid" 2>/dev/null || true
  wait "$worker_pid" 2>/dev/null || true
  wait "$imagor_pid" 2>/dev/null || true
}

trap shutdown INT TERM

set +e
wait "$imagor_pid"
status=$?
set -e

kill -TERM "$worker_pid" 2>/dev/null || true
wait "$worker_pid" 2>/dev/null || true
exit "$status"
