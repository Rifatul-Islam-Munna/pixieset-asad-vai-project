import { tryAcquireBackgroundWork, releaseBackgroundWork } from './runtime-role';

describe('shared background lane', () => {
  afterEach(() => releaseBackgroundWork());
  it('does not queue or overlap work and can be reused after release', () => {
    expect(tryAcquireBackgroundWork()).toBe(true);
    expect(tryAcquireBackgroundWork()).toBe(false);
    releaseBackgroundWork();
    expect(tryAcquireBackgroundWork()).toBe(true);
  });
});
