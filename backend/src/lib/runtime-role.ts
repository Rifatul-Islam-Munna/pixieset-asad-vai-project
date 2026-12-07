import { getHeapStatistics } from 'node:v8';
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';

const MiB = 1024 * 1024;
function numberEnv(key: string, fallback: number, min: number, max: number) {
  const value = Number(process.env[key]);
  return process.env[key]?.trim() && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}
let active: string | undefined;
let nextAllowedAt = 0;
let startedAt = Date.now();
const waiting = new Map<string, number>();
let sampleAt = performance.now();
let lastCpu = process.cpuUsage();
let cpuPercent = 0;
let lastWarningAt = 0;
let lastMetricsAt = 0;
const loopDelay = monitorEventLoopDelay({ resolution: 20 });
let loopLagMs = 0;
let diagnosticsStarted = false;

export function runtimeRole(): "combined" | "api" | "worker" {
  const role = process.env.APP_RUNTIME_ROLE?.trim().toLowerCase();
  return role === "api" || role === "worker" ? role : "combined";
}

export function backgroundPressureReason(rssMb: number, heapRatio: number, cpu: number, rssLimit: number, cpuLimit: number) {
  if (rssMb >= rssLimit) return 'rss';
  if (heapRatio >= 0.82) return 'heap';
  if (cpu >= cpuLimit) return 'cpu';
  return undefined;
}
function pressure() {
  const now = performance.now();
  const elapsed = now - sampleAt;
  if (elapsed >= 3000) {
    const current = process.cpuUsage();
    cpuPercent = (current.user - lastCpu.user + current.system - lastCpu.system) / (elapsed * 10);
    lastCpu = current;
    sampleAt = now;
  }
  const memory = process.memoryUsage();
  const constrained = process.constrainedMemory?.() || Infinity;
  const rssLimit = Math.min(numberEnv('BACKGROUND_RSS_LIMIT_MB', 1350, 128, 8192), constrained / MiB * 0.72);
  const heapRatio = memory.heapUsed / getHeapStatistics().heap_size_limit;
  const loopLimitMs = numberEnv('BACKGROUND_EVENT_LOOP_LIMIT_MS', 0, 0, 5000);
  const reason = backgroundPressureReason(memory.rss / MiB, heapRatio, cpuPercent, rssLimit, numberEnv('BACKGROUND_CPU_LIMIT_PERCENT', 150, 10, 800)) ?? (loopLimitMs > 0 && loopLagMs >= loopLimitMs ? 'event-loop' : undefined);
  const nowMs = Date.now();
  if (nowMs - lastMetricsAt >= 30_000) {
    lastMetricsAt = nowMs;
    console.info('[runtime] rssMB=' + Math.round(memory.rss / MiB) + ' heapMB=' + Math.round(memory.heapUsed / MiB) + ' externalMB=' + Math.round(memory.external / MiB) + ' cpuPercent=' + Math.round(cpuPercent) + ' loopP95Ms=' + Math.round(loopLagMs) + ' role=' + runtimeRole() + ' background=' + (active ?? 'idle'));
  }
  if (reason && nowMs - lastWarningAt >= 30_000) {
    lastWarningAt = nowMs;
    console.warn('[runtime] background deferred: ' + reason + '; rssLimitMB=' + Math.round(rssLimit));
  }
  return reason;
}
export function startRuntimeDiagnostics() {
  if (diagnosticsStarted) return;
  diagnosticsStarted = true;
  startedAt = Date.now();
  loopDelay.enable();
  pressure();
  const timer = setInterval(() => {
    loopLagMs = loopDelay.percentile(95) / 1e6;
    loopDelay.reset();
    pressure();
  }, 5_000);
  timer.unref();
}
// Only fixed worker names are queued, never jobs or payloads.
export function tryAcquireBackgroundWork(lane = 'default'): boolean {
  const now = Date.now();
  const testing = process.env.NODE_ENV === 'test';
  if (!testing && now - startedAt < numberEnv('BACKGROUND_START_DELAY_MS', 30_000, 0, 300_000)) return false;
  for (const [key, since] of waiting) if (now - since > 35_000) waiting.delete(key);
  if (!waiting.has(lane)) waiting.set(lane, now);
  if (active || now < nextAllowedAt || waiting.keys().next().value !== lane) return false;
  if (!testing && pressure()) return false;
  waiting.delete(lane);
  active = lane;
  return true;
}
export function releaseBackgroundWork(): void {
  if (active) waiting.delete(active);
  active = undefined;
  nextAllowedAt = Date.now() + (process.env.NODE_ENV === 'test' ? 0 : numberEnv('BACKGROUND_JOB_GAP_MS', 2000, 0, 60_000));
}
export function backgroundWorkerEnabled() {
  if (runtimeRole() === "api") return false;
  const explicit = String(process.env.APP_BACKGROUND_WORKER ?? '').trim();
  if (explicit) return !['0', 'false', 'no', 'off'].includes(explicit.toLowerCase());
  if (runtimeRole() === 'worker') return true;
  const pm2Instance = String(process.env.NODE_APP_INSTANCE ?? '').trim();
  return !pm2Instance || pm2Instance === '0';
}
