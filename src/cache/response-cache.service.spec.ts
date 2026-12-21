import type { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.js';
import { FakeCacheStore } from '../test-support/fake-cache-store.js';
import { ResponseCache, VERSION_KEY } from './response-cache.service.js';

const config = {
  get: (key: keyof Env) =>
    ({
      CACHE_LOCAL_TTL_MS: 60_000,
      CACHE_TTL_SECONDS: 900,
      CACHE_LOCAL_MAX_ENTRIES: 100,
    })[key as string],
} as unknown as ConfigService<Env, true>;

describe('ResponseCache', () => {
  let store: FakeCacheStore;
  let cache: ResponseCache;
  let loads: number;
  const load = async () => {
    loads++;
    return { answer: loads };
  };

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    store = new FakeCacheStore();
    cache = new ResponseCache(store, config);
    loads = 0;
  });

  afterEach(() => vi.useRealTimers());

  it('loads once, then serves from the local cache without Redis', async () => {
    await cache.getOrLoad('k', load);
    const redisReads = store.calls.get;

    for (let i = 0; i < 100; i++) {
      expect(await cache.getOrLoad('k', load)).toEqual({ answer: 1 });
    }

    expect(loads).toBe(1);
    expect(store.calls.get).toBe(redisReads);
  });

  it('collapses concurrent misses into one load', async () => {
    const results = await Promise.all(
      Array.from({ length: 50 }, () => cache.getOrLoad('k', load)),
    );

    expect(loads).toBe(1);
    expect(new Set(results.map((r) => r.answer))).toEqual(new Set([1]));
  });

  it('shares loaded values between instances through Redis', async () => {
    await cache.getOrLoad('k', load);
    const other = new ResponseCache(store, config);

    expect(await other.getOrLoad('k', load)).toEqual({ answer: 1 });
    expect(loads).toBe(1);
  });

  it('caches "not found" (null) too', async () => {
    let lookups = 0;
    const missing = async () => {
      lookups++;
      return null;
    };

    await cache.getOrLoad('nope', missing);
    expect(await cache.getOrLoad('nope', missing)).toBeNull();
    expect(lookups).toBe(1);
  });

  it('expires local entries after their TTL, then reads Redis', async () => {
    await cache.getOrLoad('k', load);
    vi.advanceTimersByTime(61_000);

    expect(await cache.getOrLoad('k', load)).toEqual({ answer: 1 });
    expect(loads).toBe(1);
  });

  it('invalidate() retires every key, on every instance', async () => {
    const other = new ResponseCache(store, config);
    await cache.getOrLoad('k', load);
    await other.getOrLoad('k', load);

    await cache.invalidate();

    expect(store.data.get(VERSION_KEY)).toBe('1');
    expect(await cache.getOrLoad('k', load)).toEqual({ answer: 2 });
    // The other instance notices within the version check interval.
    vi.advanceTimersByTime(5_001);
    expect(await other.getOrLoad('k', load)).toEqual({ answer: 2 });
    expect(loads).toBe(2);
  });

  it('keeps serving when Redis is down', async () => {
    store.down = true;

    expect(await cache.getOrLoad('k', load)).toEqual({ answer: 1 });
    expect(await cache.getOrLoad('k', load)).toEqual({ answer: 1 });
    expect(loads).toBe(1);
  });

  it('skips Redis entirely while it is disconnected', async () => {
    store.disconnected = true;

    expect(await cache.getOrLoad('k', load)).toEqual({ answer: 1 });
    await cache.invalidate();
    expect(await cache.getOrLoad('k', load)).toEqual({ answer: 2 });
    expect(store.calls).toEqual({ get: 0, set: 0, incr: 0 });

    // Reconnected: the invalidation it missed is sent.
    store.disconnected = false;
    vi.advanceTimersByTime(5_001);
    await cache.getOrLoad('k', load);
    expect(store.data.get(VERSION_KEY)).toBe('1');
  });

  it('retries a missed invalidation once Redis is back', async () => {
    await cache.getOrLoad('k', load);
    store.down = true;
    await cache.invalidate(); // INCR fails; the local cache is cleared anyway
    expect(await cache.getOrLoad('k', load)).toEqual({ answer: 2 });

    store.down = false;
    vi.advanceTimersByTime(5_001);
    await cache.getOrLoad('k', load);

    expect(store.data.get(VERSION_KEY)).toBe('1');
  });
});
