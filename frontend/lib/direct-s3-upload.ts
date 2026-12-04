export type DirectUploadPartTicket = { partNumber: number; url: string };
export type DirectUploadTicket = {
  objectKey: string;
  strategy?: "single" | "multipart";
  uploadUrl?: string;
  uploadId?: string;
  partSize?: number;
  parts?: DirectUploadPartTicket[];
  expiresInSeconds: number;
};
export type DirectUploadMetadata = {
  name: string;
  type: string;
  size: number;
  durationSeconds?: number;
  width?: number;
  height?: number;
};
export type CompletedDirectUpload = DirectUploadMetadata & {
  objectKey: string;
  uploadId?: string;
  parts?: Array<{ partNumber: number; etag: string }>;
};

export type DirectUploadEvent = {
  type: "uploading" | "retrying" | "uploaded";
  fileName: string;
  message: string;
  attempt?: number;
  maxAttempts?: number;
  partNumber?: number;
  totalParts?: number;
};

export type DirectUploadStats = {
  transferredBytes: number;
  totalBytes: number;
  bytesPerSecond: number;
  megabitsPerSecond: number;
  percent: number;
};

type UploadParallelism = {
  fileConcurrency: number;
  multipartConcurrency: number;
  requestConcurrency: number;
};

type NetworkRunner = <T>(task: () => Promise<T>) => Promise<T>;

const DEFAULT_FILE_CONCURRENCY = 8;
const DEFAULT_MULTIPART_CONCURRENCY = 8;
const DEFAULT_REQUEST_CONCURRENCY = 12;
const METADATA_CONCURRENCY = 4;
const PROGRESS_INTERVAL_MS = 100;
const STATS_INTERVAL_MS = 250;
const UPLOAD_MAX_ATTEMPTS = 4;
const UPLOAD_STALL_TIMEOUT_MS = 45_000;

let activeDirectUploadOperations = 0;
let uploadBeforeUnloadGuardInstalled = false;

function beginDirectUploadOperation() {
  activeDirectUploadOperations += 1;
  if (
    uploadBeforeUnloadGuardInstalled ||
    typeof window === "undefined"
  )
    return;

  window.addEventListener("beforeunload", (event) => {
    if (activeDirectUploadOperations <= 0) return;
    event.preventDefault();
    event.returnValue = "";
  });
  uploadBeforeUnloadGuardInstalled = true;
}

function endDirectUploadOperation() {
  activeDirectUploadOperations = Math.max(
    0,
    activeDirectUploadOperations - 1,
  );
}

export function beginDirectUploadSessionGuard() {
  beginDirectUploadOperation();
}

export function endDirectUploadSessionGuard() {
  endDirectUploadOperation();
}

export async function uploadFilesDirectlyToS3(
  files: File[],
  tickets: DirectUploadTicket[],
  onProgress?: (percent: number) => void,
  concurrency?: number,
  onNetworkActivity?: () => void,
  onEvent?: (event: DirectUploadEvent) => void,
  onStats?: (stats: DirectUploadStats) => void,
) {
  if (files.length !== tickets.length)
    throw new Error("Upload authorization mismatch");

  beginDirectUploadOperation();
  try {
  const parallelism = getUploadParallelism(tickets, concurrency);
  const runWithNetworkSlot = createConcurrencyLimiter(
    parallelism.requestConcurrency,
  );
  const loaded = files.map(() => 0);
  const total = files.reduce((sum, file) => sum + file.size, 0);
  const completed = new Array<CompletedDirectUpload>(files.length);
  let nextIndex = 0;
  const progress = createThrottledProgressReporter(onProgress);
  const stats = createUploadStatsReporter(total, onStats);

  const report = () => {
    const percent = total
      ? Math.min(
          100,
          Math.round(
            (loaded.reduce((sum, value) => sum + value, 0) / total) * 100,
          ),
        )
      : 100;
    progress.update(percent);
    stats.update(loaded.reduce((sum, value) => sum + value, 0), percent);
  };

  const worker = async () => {
    while (nextIndex < files.length) {
      const index = nextIndex++;
      const file = files[index];
      const ticket = tickets[index];

      onEvent?.({
        type: "uploading",
        fileName: file.name,
        message:
          ticket.strategy === "multipart"
            ? `Uploading to Gallerista server: ${file.name} (${ticket.parts?.length ?? 0} parts)`
            : `Uploading to Gallerista server: ${file.name}`,
      });

      if (ticket.strategy === "multipart") {
        const multipart = await putMultipartFile(
          file,
          ticket,
          parallelism.multipartConcurrency,
          runWithNetworkSlot,
          (bytes) => {
            loaded[index] = bytes;
            onNetworkActivity?.();
            report();
          },
          file.name,
          onEvent,
        );
        completed[index] = {
          objectKey: ticket.objectKey,
          ...(await fileUploadMetadata(file)),
          uploadId: ticket.uploadId,
          parts: multipart,
        };
      } else {
        if (!ticket.uploadUrl) throw new Error("Missing direct upload URL");
        await runWithNetworkSlot(() =>
          putBlobWithRetry(
            file,
            ticket.uploadUrl!,
            file.type,
            (bytes) => {
              loaded[index] = bytes;
              onNetworkActivity?.();
              report();
            },
            false,
            (attempt, maxAttempts) => {
              onEvent?.({
                type: "retrying",
                fileName: file.name,
                attempt,
                maxAttempts,
                message: `Retrying ${file.name} automatically (${attempt}/${maxAttempts})`,
              });
            },
          ),
        );
        completed[index] = {
          objectKey: ticket.objectKey,
          ...(await fileUploadMetadata(file)),
        };
      }

      loaded[index] = file.size;
      report();
      onEvent?.({
        type: "uploaded",
        fileName: file.name,
        message: `${file.name} uploaded to Gallerista server successfully`,
      });
    }
  };

  await Promise.all(
    Array.from(
      {
        length: Math.min(
          parallelism.fileConcurrency,
          Math.max(1, files.length),
        ),
      },
      worker,
    ),
  );

  progress.finish();
  stats.finish(total);
  return completed;
  } finally {
    endDirectUploadOperation();
  }
}
function getUploadParallelism(
  tickets: DirectUploadTicket[],
  requestedFileConcurrency?: number,
): UploadParallelism {
  const activeFiles = Math.max(1, tickets.length);
  const hasMultipart = tickets.some(
    (ticket) => ticket.strategy === "multipart",
  );
  const multipartConcurrency =
    activeFiles >= 3
      ? 3
      : activeFiles === 2
        ? 4
        : DEFAULT_MULTIPART_CONCURRENCY;

  return {
    fileConcurrency:
      requestedFileConcurrency ?? (hasMultipart ? DEFAULT_FILE_CONCURRENCY : 8),
    multipartConcurrency,
    requestConcurrency: DEFAULT_REQUEST_CONCURRENCY,
  };
}

function createThrottledProgressReporter(
  onProgress?: (percent: number) => void,
) {
  let pendingPercent = 0;
  let emittedPercent = -1;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const emit = () => {
    timer = undefined;
    if (!onProgress || pendingPercent <= emittedPercent) return;
    emittedPercent = pendingPercent;
    onProgress(emittedPercent);
  };

  return {
    update(percent: number) {
      pendingPercent = Math.max(pendingPercent, Math.min(100, percent));
      if (!onProgress || timer) return;
      timer = setTimeout(emit, PROGRESS_INTERVAL_MS);
    },
    finish() {
      pendingPercent = 100;
      if (timer) clearTimeout(timer);
      timer = undefined;
      emit();
    },
  };
}

function createUploadStatsReporter(
  totalBytes: number,
  onStats?: (stats: DirectUploadStats) => void,
) {
  let lastAt = typeof performance !== "undefined" ? performance.now() : Date.now();
  let lastBytes = 0;
  let smoothedBytesPerSecond = 0;

  const emit = (transferredBytes: number, percent: number, force = false) => {
    if (!onStats) return;
    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    const elapsedMs = Math.max(1, now - lastAt);
    if (!force && elapsedMs < STATS_INTERVAL_MS) return;

    const deltaBytes = transferredBytes - lastBytes;
    if (deltaBytes >= 0) {
      const instantBytesPerSecond = (deltaBytes * 1000) / elapsedMs;
      smoothedBytesPerSecond =
        smoothedBytesPerSecond > 0
          ? smoothedBytesPerSecond * 0.65 + instantBytesPerSecond * 0.35
          : instantBytesPerSecond;
    } else {
      smoothedBytesPerSecond = 0;
    }

    lastAt = now;
    lastBytes = transferredBytes;
    onStats({
      transferredBytes: Math.max(0, Math.min(totalBytes, transferredBytes)),
      totalBytes,
      bytesPerSecond: Math.max(0, smoothedBytesPerSecond),
      megabitsPerSecond: Math.max(0, (smoothedBytesPerSecond * 8) / 1_000_000),
      percent: Math.max(0, Math.min(100, percent)),
    });
  };

  return {
    update(transferredBytes: number, percent: number) {
      emit(transferredBytes, percent);
    },
    finish(transferredBytes: number) {
      emit(transferredBytes, 100, true);
    },
  };
}

function createConcurrencyLimiter(limit: number): NetworkRunner {
  const max = Math.max(1, Math.floor(limit));
  let active = 0;
  const queue: Array<() => void> = [];

  const acquire = () =>
    new Promise<void>((resolve) => {
      if (active < max) {
        active += 1;
        resolve();
        return;
      }
      queue.push(() => {
        active += 1;
        resolve();
      });
    });

  const release = () => {
    active = Math.max(0, active - 1);
    queue.shift()?.();
  };

  return async <T>(task: () => Promise<T>) => {
    await acquire();
    try {
      return await task();
    } finally {
      release();
    }
  };
}
async function putMultipartFile(
  file: File,
  ticket: DirectUploadTicket,
  multipartConcurrency: number,
  runWithNetworkSlot: NetworkRunner,
  onProgress: (bytes: number) => void,
  fileName: string,
  onEvent?: (event: DirectUploadEvent) => void,
) {
  if (!ticket.uploadId || !ticket.partSize || !ticket.parts?.length) {
    throw new Error("Invalid multipart upload authorization");
  }

  const partLoaded = ticket.parts.map(() => 0);
  const completed = new Array<{ partNumber: number; etag: string }>(
    ticket.parts.length,
  );
  let nextPart = 0;

  const report = () =>
    onProgress(
      Math.min(
        file.size,
        partLoaded.reduce((sum, value) => sum + value, 0),
      ),
    );

  const worker = async () => {
    while (nextPart < ticket.parts!.length) {
      const index = nextPart++;
      const part = ticket.parts![index];
      const start = index * ticket.partSize!;
      const end = Math.min(file.size, start + ticket.partSize!);
      const blob = file.slice(start, end);

      const etag = await runWithNetworkSlot(() =>
        putBlobWithRetry(
          blob,
          part.url,
          undefined,
          (bytes) => {
            partLoaded[index] = bytes;
            report();
          },
          false,
          (attempt, maxAttempts) => {
            onEvent?.({
              type: "retrying",
              fileName,
              attempt,
              maxAttempts,
              partNumber: part.partNumber,
              totalParts: ticket.parts?.length ?? 0,
              message: `Retrying part ${part.partNumber}/${ticket.parts?.length ?? 0} of ${fileName} (${attempt}/${maxAttempts})`,
            });
          },
        ),
      );

      partLoaded[index] = blob.size;
      completed[index] = { partNumber: part.partNumber, etag };
      report();
    }
  };

  await Promise.all(
    Array.from(
      {
        length: Math.min(
          Math.max(1, multipartConcurrency),
          ticket.parts.length,
        ),
      },
      worker,
    ),
  );

  return completed;
}

async function putBlobWithRetry(
  blob: Blob,
  uploadUrl: string,
  contentType: string | undefined,
  onProgress: (bytes: number) => void,
  requireEtag = false,
  onRetry?: (attempt: number, maxAttempts: number, error: Error) => void,
) {
  let lastError: unknown;
  for (let attempt = 1; attempt <= UPLOAD_MAX_ATTEMPTS; attempt += 1) {
    try {
      return await putBlob(
        blob,
        uploadUrl,
        contentType,
        onProgress,
        requireEtag,
      );
    } catch (error) {
      lastError = error;
      if (attempt >= UPLOAD_MAX_ATTEMPTS) break;
      onProgress(0);
      onRetry?.(
        attempt + 1,
        UPLOAD_MAX_ATTEMPTS,
        error instanceof Error ? error : new Error(String(error)),
      );
      await new Promise((resolve) =>
        setTimeout(resolve, 350 * 2 ** (attempt - 1)),
      );
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Upload failed");
}

function putBlob(
  blob: Blob,
  uploadUrl: string,
  contentType: string | undefined,
  onProgress: (bytes: number) => void,
  requireEtag = false,
) {
  return new Promise<string>((resolve, reject) => {
    const request = new XMLHttpRequest();
    let stalled = false;
    let stallTimer: ReturnType<typeof setTimeout> | undefined;

    const clearStallTimer = () => {
      if (stallTimer) clearTimeout(stallTimer);
      stallTimer = undefined;
    };
    const armStallTimer = () => {
      clearStallTimer();
      stallTimer = setTimeout(() => {
        stalled = true;
        request.abort();
      }, UPLOAD_STALL_TIMEOUT_MS);
    };

    request.open("PUT", uploadUrl);
    if (contentType) request.setRequestHeader("Content-Type", contentType);
    request.upload.onprogress = (event) => {
      armStallTimer();
      onProgress(event.loaded);
    };
    request.onload = () => {
      clearStallTimer();
      if (request.status >= 200 && request.status < 300) {
        const etag = request.getResponseHeader("ETag");
        if (requireEtag && !etag && blob.size > 0) {
          reject(new Error("Upload confirmation was incomplete. Please try again."));
          return;
        }
        resolve(etag || "");
        return;
      }
      reject(new Error(`Gallerista upload failed (${request.status})`));
    };
    request.onerror = () => {
      clearStallTimer();
      reject(new Error("Could not connect to Gallerista server"));
    };
    request.onabort = () => {
      clearStallTimer();
      reject(
        new Error(
          stalled
            ? "Upload stalled with no network progress"
            : "Upload cancelled",
        ),
      );
    };
    armStallTimer();
    request.send(blob);
  });
}

export async function directUploadMetadata(files: File[]) {
  const metadata = new Array<DirectUploadMetadata>(files.length);
  let nextIndex = 0;

  const worker = async () => {
    while (nextIndex < files.length) {
      const index = nextIndex++;
      metadata[index] = await fileUploadMetadata(files[index]);
    }
  };

  await Promise.all(
    Array.from(
      { length: Math.min(METADATA_CONCURRENCY, Math.max(1, files.length)) },
      worker,
    ),
  );
  return metadata;
}

async function fileUploadMetadata(file: File): Promise<DirectUploadMetadata> {
  const base = { name: file.name, type: file.type, size: file.size };
  if (!file.type.startsWith("video/")) return base;
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    const cleanup = () => URL.revokeObjectURL(url);
    video.preload = "metadata";
    video.onloadedmetadata = () => {
      const metadata = {
        ...base,
        durationSeconds: Number.isFinite(video.duration)
          ? Math.ceil(video.duration)
          : 0,
        width: video.videoWidth || 0,
        height: video.videoHeight || 0,
      };
      cleanup();
      resolve(metadata);
    };
    video.onerror = () => {
      cleanup();
      resolve(base);
    };
    video.src = url;
  });
}

export function batches<T>(items: T[], size: number) {
  const result: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    result.push(items.slice(index, index + size));
  }
  return result;
}
