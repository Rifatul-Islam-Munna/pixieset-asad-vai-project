/** Bounds active asynchronous work across all requests, not just one batch.
 * A released slot is handed directly to the oldest waiter. No image bytes
 * are buffered by the pool and no normal request is rejected by it.
 */
export class AsyncTaskPool {
  private active = 0;
  private readonly waiting: (() => void)[] = [];

  constructor(private readonly limit: number) {
    if (!Number.isSafeInteger(limit) || limit < 1) throw new RangeError('Invalid task pool size');
  }

  async run<T>(task: () => Promise<T>): Promise<T> {
    if (this.active < this.limit) this.active++;
    else await new Promise<void>(resolve => this.waiting.push(resolve));
    try {
      return await task();
    } finally {
      const next = this.waiting.shift();
      if (next) next();
      else this.active--;
    }
  }
}
