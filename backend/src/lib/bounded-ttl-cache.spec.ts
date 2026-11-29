import { BoundedTtlCache } from './bounded-ttl-cache';

describe('bounded TTL cache memory retention', () => {
  beforeEach(() => jest.useFakeTimers().setSystemTime(0));
  afterEach(() => jest.useRealTimers());

  it('releases expired values even when their users never return', () => {
    const cache = new BoundedTtlCache<number[]>(2, 4);
    cache.set('inactive', [1, 2, 3, 4], 1000, 4);
    jest.advanceTimersByTime(1000);
    cache.prune();
    cache.set('new', [5, 6, 7, 8], 1000, 4);
    expect(cache.get('inactive')).toBeUndefined();
    expect(cache.get('new')).toEqual([5, 6, 7, 8]);
  });

  it('evicts least recently used keys at the entry ceiling', () => {
    const cache = new BoundedTtlCache<string>(2, 100);
    cache.set('first', 'one', 1000);
    cache.set('second', 'two', 1000);
    expect(cache.get('first')).toBe('one');
    cache.set('third', 'three', 1000);
    expect(cache.get('second')).toBeUndefined();
    expect(cache.get('first')).toBe('one');
    expect(cache.get('third')).toBe('three');
  });

  it('bounds total vector count across differently sized owners', () => {
    const cache = new BoundedTtlCache<string>(16, 4096);
    cache.set('small', 'small owner', 1000, 100);
    cache.set('large', 'large owner', 1000, 4000);
    expect(cache.get('small')).toBeUndefined();
    expect(cache.get('large')).toBe('large owner');
    cache.set('oversized', 'oversized owner', 1000, 4097);
    expect(cache.get('oversized')).toBeUndefined();
    expect(cache.get('large')).toBe('large owner');
  });

  it('accounts for replacement, deletion and clearing without losing capacity', () => {
    const cache = new BoundedTtlCache<string>(2, 4);
    cache.set('owner', 'old', 1000, 4);
    cache.set('owner', 'updated', 1000, 3);
    cache.set('other', 'other', 1000, 1);
    expect(cache.get('owner')).toBe('updated');
    cache.delete('owner');
    cache.set('new', 'new', 1000, 3);
    expect(cache.get('other')).toBe('other');
    cache.clear();
    cache.set('full', 'full', 1000, 4);
    expect(cache.get('full')).toBe('full');
  });

  it('reads do not prolong expiry', () => {
    const cache = new BoundedTtlCache<string>(2, 4);
    cache.set('key', 'value', 1000);
    jest.advanceTimersByTime(999);
    expect(cache.get('key')).toBe('value');
    jest.advanceTimersByTime(1);
    expect(cache.get('key')).toBeUndefined();
  });
});
