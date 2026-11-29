import { AsyncTaskPool } from './async-task-pool';

describe('AsyncTaskPool', () => {
  it('bounds concurrent work across overlapping requests and preserves results', async () => {
    const pool = new AsyncTaskPool(16);
    let active = 0;
    let peak = 0;
    const task = (value: number) => pool.run(async () => {
      active++;
      peak = Math.max(peak, active);
      try {
        await new Promise(resolve => setImmediate(resolve));
        return value;
      } finally {
        active--;
      }
    });
    const result = await Promise.all(Array.from({ length: 240 }, (_, index) => task(index)));
    expect(result).toEqual(Array.from({ length: 240 }, (_, index) => index));
    expect(peak).toBe(16);
    expect(active).toBe(0);
  });

  it('releases a slot when a task rejects, without dropping waiting tasks', async () => {
    const pool = new AsyncTaskPool(1);
    const error = pool.run(async () => { throw new Error('storage unavailable'); });
    const next = pool.run(async () => 'next');
    await expect(error).rejects.toThrow('storage unavailable');
    await expect(next).resolves.toBe('next');
    await expect(pool.run(async () => 'again')).resolves.toBe('again');
  });
});
