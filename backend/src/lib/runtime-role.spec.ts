import { tryAcquireBackgroundWork, releaseBackgroundWork, backgroundPressureReason, backgroundWorkerEnabled, runtimeRole } from './runtime-role';

describe('shared background lane', () => {
  afterEach(() => releaseBackgroundWork());
  it('blocks new work when RSS, heap or CPU exceeds the budget', () => {
    expect(backgroundPressureReason(851, 0.2, 5, 850, 75)).toBe('rss');
    expect(backgroundPressureReason(200, 0.83, 5, 850, 75)).toBe('heap');
    expect(backgroundPressureReason(200, 0.2, 76, 850, 75)).toBe('cpu');
    expect(backgroundPressureReason(200, 0.2, 20, 850, 75)).toBeUndefined();
  });
  it('gives waiting workers a turn instead of letting the fastest poller monopolize the lane', () => {
    expect(tryAcquireBackgroundWork('first')).toBe(true);
    expect(tryAcquireBackgroundWork('second')).toBe(false);
    releaseBackgroundWork();
    expect(tryAcquireBackgroundWork('first')).toBe(false);
    expect(tryAcquireBackgroundWork('second')).toBe(true);
    releaseBackgroundWork();
    expect(tryAcquireBackgroundWork('first')).toBe(true);
  });
  it('does not queue or overlap work and can be reused after release', () => {
    expect(tryAcquireBackgroundWork()).toBe(true);
    expect(tryAcquireBackgroundWork()).toBe(false);
    releaseBackgroundWork();
    expect(tryAcquireBackgroundWork()).toBe(true);
  });
});

describe('explicit API/worker isolation', () => {
  it('disables workers in API mode and enables the dedicated worker without relying on a PM2 instance number', () => {
    const oldRole = process.env.APP_RUNTIME_ROLE, oldWorker = process.env.APP_BACKGROUND_WORKER, oldInstance = process.env.NODE_APP_INSTANCE;
    try {
      process.env.APP_RUNTIME_ROLE = 'api'; process.env.APP_BACKGROUND_WORKER = '1';
      expect(runtimeRole()).toBe('api'); expect(backgroundWorkerEnabled()).toBe(false);
      process.env.APP_RUNTIME_ROLE = 'worker'; delete process.env.APP_BACKGROUND_WORKER; process.env.NODE_APP_INSTANCE = '1';
      expect(backgroundWorkerEnabled()).toBe(true);
      process.env.APP_RUNTIME_ROLE = 'combined'; expect(backgroundWorkerEnabled()).toBe(false);
    } finally {
      for (const [key, value] of Object.entries({ APP_RUNTIME_ROLE: oldRole, APP_BACKGROUND_WORKER: oldWorker, NODE_APP_INSTANCE: oldInstance })) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
    }
  });
});
