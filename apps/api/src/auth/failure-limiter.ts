/**
 * Counts recent *failures* per key (a class code, an email) and locks the key once there are too
 * many in the window. Unlike a plain request rate limit, successful logins never count, so a whole
 * class logging in at once is never blocked; only guessing is.
 *
 * In-memory and per process: fine for one API instance. With several instances, move this to a
 * shared store (Postgres or Redis) before scaling out (see PLAN T12.4).
 */
export class FailureLimiter {
  private readonly failures = new Map<string, number[]>();

  constructor(
    private readonly opts: { max: number; windowMs: number; maxKeys?: number },
    private readonly now: () => number = Date.now,
  ) {}

  /** Seconds until the key unlocks, or 0 when it isn't locked. */
  lockedForSeconds(key: string): number {
    const recent = this.recent(key);
    if (recent.length < this.opts.max) return 0;
    const oldestCounted = recent[recent.length - this.opts.max] ?? this.now();
    return Math.max(1, Math.ceil((oldestCounted + this.opts.windowMs - this.now()) / 1000));
  }

  recordFailure(key: string): void {
    const recent = this.recent(key);
    recent.push(this.now());
    this.failures.delete(key); // re-insert so Map order tracks most recent activity
    this.failures.set(key, recent);
    this.evictIfTooMany();
  }

  private recent(key: string): number[] {
    const cutoff = this.now() - this.opts.windowMs;
    const kept = (this.failures.get(key) ?? []).filter((t) => t > cutoff);
    if (kept.length === 0) this.failures.delete(key);
    return kept;
  }

  /** Bounds memory if someone sprays random keys: drop the least recently failed keys. */
  private evictIfTooMany(): void {
    const maxKeys = this.opts.maxKeys ?? 50_000;
    for (const key of this.failures.keys()) {
      if (this.failures.size <= maxKeys) break;
      this.failures.delete(key);
    }
  }
}
