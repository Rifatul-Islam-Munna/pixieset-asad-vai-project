/** Bounds retained values by both key count and caller-supplied weight. */
export class BoundedTtlCache<T> {
  private readonly entries = new Map<string, { value: T; expiresAt: number; weight: number }>();
  private weight = 0;

  constructor(private readonly maxEntries: number, private readonly maxWeight: number) {}

  get(key: string): T | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= Date.now()) {
      this.delete(key);
      return undefined;
    }
    // Refresh eviction order without extending the value's lifetime.
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry.value;
  }

  set(key: string, value: T, ttlMs: number, weight = 1): void {
    this.prune();
    this.delete(key);
    weight = Math.max(1, weight);
    if (!Number.isFinite(weight) || weight > this.maxWeight || ttlMs <= 0) return;
    while (this.entries.size >= this.maxEntries || this.weight + weight > this.maxWeight) {
      const oldest = this.entries.keys().next();
      if (oldest.done) return;
      this.delete(oldest.value);
    }
    this.entries.set(key, { value, expiresAt: Date.now() + ttlMs, weight });
    this.weight += weight;
  }

  /** Write through a cached snapshot without indefinitely postponing its DB refresh. */
  update(key: string, value: T, weight = 1): void {
    const entry = this.entries.get(key);
    if (!entry) return;
    this.set(key, value, entry.expiresAt - Date.now(), weight);
  }

  delete(key: string): void {
    const entry = this.entries.get(key);
    if (!entry) return;
    this.weight -= entry.weight;
    this.entries.delete(key);
  }

  prune(): void {
    const now = Date.now();
    for (const [key, entry] of this.entries) {
      if (entry.expiresAt <= now) this.delete(key);
    }
  }

  clear(): void {
    this.entries.clear();
    this.weight = 0;
  }
}
