import type { CacheStore } from '../cache/cache-store.js';

/** An in-memory stand-in for Redis that counts calls and can be switched off. */
export class FakeCacheStore implements CacheStore {
  readonly data = new Map<string, string>();
  calls = { get: 0, set: 0, incr: 0 };
  /** Commands fail (Redis errors mid-call). */
  down = false;
  /** Not connected: `isAvailable()` is false. */
  disconnected = false;

  isAvailable(): boolean {
    return !this.disconnected;
  }

  async get(key: string): Promise<string | null> {
    this.calls.get++;
    this.failIfDown();
    return this.data.get(key) ?? null;
  }

  async set(key: string, value: string): Promise<void> {
    this.calls.set++;
    this.failIfDown();
    this.data.set(key, value);
  }

  async incr(key: string): Promise<number> {
    this.calls.incr++;
    this.failIfDown();
    const next = Number(this.data.get(key) ?? 0) + 1;
    this.data.set(key, String(next));
    return next;
  }

  private failIfDown(): void {
    if (this.down) throw new Error('Redis is down');
  }
}
