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

module.exports = {
  apps: [
    {
      name: "gallerista-backend",
      script: "dist/main.js",
      // A single process keeps native image memory and background work bounded.
      exec_mode: "fork",
      instances: 1,
      autorestart: true,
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
