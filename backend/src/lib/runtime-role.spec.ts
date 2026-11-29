import { tryAcquireBackgroundWork, releaseBackgroundWork, backgroundPressureReason } from './runtime-role';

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
