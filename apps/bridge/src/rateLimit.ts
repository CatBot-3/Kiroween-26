/** Token bucket per key (client IP). In memory; one process. */
export class RateLimiter {
  private buckets = new Map<string, { tokens: number; last: number }>();
  private readonly perMs: number;
  private readonly burst: number;
  private readonly now: () => number;

  constructor(opts: { perMinute: number; burst: number; now?: () => number }) {
    this.perMs = opts.perMinute / 60_000;
    this.burst = opts.burst;
    this.now = opts.now ?? Date.now;
  }

  /** Take one token. Returns 0 when allowed, else seconds to wait. */
  take(key: string): number {
    const t = this.now();
    const b = this.buckets.get(key) ?? { tokens: this.burst, last: t };
    b.tokens = Math.min(this.burst, b.tokens + (t - b.last) * this.perMs);
    b.last = t;
    if (b.tokens >= 1) {
      b.tokens -= 1;
      this.buckets.set(key, b);
      this.prune(t);
      return 0;
    }
    this.buckets.set(key, b);
    return Math.ceil((1 - b.tokens) / this.perMs / 1000);
  }

  private prune(t: number) {
    if (this.buckets.size < 10_000) return;
    for (const [k, b] of this.buckets) if (t - b.last > 3_600_000) this.buckets.delete(k);
  }
}
