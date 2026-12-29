const { totalmem } = require('node:os');

// PM2's RSS restart check cannot prevent V8 from hitting a smaller heap cap.
// Size both limits from the container budget, leaving room for Sharp, Buffers,
// stacks and the PM2 supervisor. No cgroup limit is reported as zero.
const constrainedBytes = process.constrainedMemory?.() || Infinity;
const memoryMb = Math.floor(Math.min(totalmem(), constrainedBytes) / 1024 / 1024);
const safeHeapMb = Math.max(128, Math.floor(memoryMb * 0.6));
const configuredHeapMb = Number(process.env.BACKEND_MAX_OLD_SPACE_SIZE_MB);
const heapMb = Number.isInteger(configuredHeapMb) && configuredHeapMb >= 128
  ? Math.min(configuredHeapMb, safeHeapMb)
  : Math.min(1024, safeHeapMb);
const restartMb = Math.min(Math.floor(memoryMb * 0.85), heapMb + 640);

const combined = {
  apps: [
    {
      name: "gallerista-backend",
      script: "dist/main.js",
      // A single process keeps native image memory and background work bounded.
      exec_mode: "fork",
      instances: 1,
      autorestart: true,
      // Availability failures must stay stopped until an explicit restart.
      stop_exit_codes: [78],
      max_memory_restart: process.env.BACKEND_MAX_MEMORY_RESTART || `${restartMb}M`,
      kill_timeout: 10000,
      listen_timeout: 10000,
      exp_backoff_restart_delay: 100,
      node_args: `--max-old-space-size=${heapMb}`,
      env: {
        NODE_ENV: "production",
        MALLOC_ARENA_MAX: "2",
        UV_THREADPOOL_SIZE: "2",
      },
    },
  ],
};

// Split only on explicit request: two Nest processes need more baseline RAM.
// The API serves traffic; a single dedicated worker consumes persisted jobs.
if (process.env.BACKEND_PROCESS_MODE === "split") {
  if (memoryMb < 3072) throw new Error("Split backend needs at least 3072 MB of available container RAM; use combined mode or separate containers.");
  const api = combined.apps[0];
  const apiHeap = Math.min(768, Math.floor(memoryMb * 0.23));
  const workerHeap = Math.min(1024, Math.floor(memoryMb * 0.30));
  const workerRss = Math.min(workerHeap + 384, Math.floor(memoryMb * 0.43));
  module.exports = { apps: [
    { ...api, node_args: "--max-old-space-size=" + apiHeap, max_memory_restart: (apiHeap + 256) + "M", env: { ...api.env, APP_RUNTIME_ROLE: "api", APP_BACKGROUND_WORKER: "0" } },
    { ...api, name: "gallerista-worker", node_args: "--max-old-space-size=" + workerHeap, max_memory_restart: workerRss + "M", env: { ...api.env, APP_RUNTIME_ROLE: "worker", APP_BACKGROUND_WORKER: "1", BACKGROUND_RSS_LIMIT_MB: String(workerRss - 96) } },
  ] };
} else {
  module.exports = combined;
}
