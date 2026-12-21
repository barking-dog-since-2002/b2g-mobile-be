import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.js';
import { CACHE_STORE, type CacheStore } from './cache-store.js';
import { TtlLru } from './ttl-lru.js';

/** Redis key holding the data version; part of every cache key. */
export const VERSION_KEY = 'b2g:data-version';
/** How long an instance trusts its copy of the data version. */
const VERSION_CHECK_MS = 5_000;

/**
 * Read-through cache for API responses, in front of Postgres:
 *
 *   in-process LRU  →  Redis  →  loader (the database)
 *
 * - Keys carry the data version (`b2g:v1:g{version}:{key}`). `invalidate()`
 *   bumps the version, which retires every key at once on every instance
 *   (each re-reads the version within VERSION_CHECK_MS). Old keys expire by TTL.
 * - Concurrent misses for one key share one load (single flight), so a burst
 *   of identical requests reaches the database once.
 * - `null` results (not found) are cached too: spamming a bad slug doesn't
 *   reach the database either.
 * - Redis is optional for correctness: when it fails, the local cache and the
 *   database serve, and a missed invalidation is retried.
 *
 * Values must be JSON-serializable (they are stored as JSON in Redis).
 */
@Injectable()
export class ResponseCache {
  private readonly logger = new Logger(ResponseCache.name);
  private readonly local: TtlLru<{ value: unknown }>;
  private readonly inflight = new Map<string, Promise<unknown>>();
  private readonly localTtlMs: number;
  private readonly redisTtlSeconds: number;

  private version = 'local';
  private versionCheckedAt = -Infinity;
  private versionRead: Promise<string> | null = null;
  private invalidationPending = false;

  constructor(
    @Inject(CACHE_STORE) private readonly store: CacheStore,
    config: ConfigService<Env, true>,
  ) {
    this.localTtlMs = config.get('CACHE_LOCAL_TTL_MS', { infer: true });
    this.redisTtlSeconds = config.get('CACHE_TTL_SECONDS', { infer: true });
    this.local = new TtlLru(
      config.get('CACHE_LOCAL_MAX_ENTRIES', { infer: true }),
    );
  }

  /** The cached value for `key`, or what `load` returns (then cached). */
  async getOrLoad<T>(key: string, load: () => Promise<T>): Promise<T> {
    const fullKey = `b2g:v1:g${await this.currentVersion()}:${key}`;

    const hit = this.local.get(fullKey);
    if (hit) return hit.value as T;

    const pending = this.inflight.get(fullKey);
    if (pending) return pending as Promise<T>;

    const loading = this.readThrough(fullKey, load).finally(() =>
      this.inflight.delete(fullKey),
    );
    this.inflight.set(fullKey, loading);
    return loading;
  }

  /** Retires every cached response (called by the sync after it changed data). */
  async invalidate(): Promise<void> {
    this.local.clear();
    this.invalidationPending = true;
    await this.bumpVersion();
  }

  private async readThrough<T>(
    fullKey: string,
    load: () => Promise<T>,
  ): Promise<T> {
    const shared = await this.tryStore(() => this.store.get(fullKey));
    if (shared != null) {
      const entry = JSON.parse(shared) as { value: T };
      this.local.set(fullKey, entry, this.localTtlMs);
      return entry.value;
    }

    const value = await load();
    const entry = { value };
    this.local.set(fullKey, entry, this.localTtlMs);
    await this.tryStore(() =>
      this.store.set(fullKey, JSON.stringify(entry), this.redisTtlSeconds),
    );
    return value;
  }

  private async currentVersion(): Promise<string> {
    if (Date.now() - this.versionCheckedAt < VERSION_CHECK_MS)
      return this.version;
    this.versionRead ??= this.readVersion().finally(() => {
      this.versionRead = null;
    });
    return this.versionRead;
  }

  private async readVersion(): Promise<string> {
    if (this.invalidationPending) await this.bumpVersion();
    const stored = await this.tryStore(() => this.store.get(VERSION_KEY));
    // On a Redis failure, keep the last known version and ask again later.
    if (stored !== undefined) this.version = stored ?? '0';
    this.versionCheckedAt = Date.now();
    return this.version;
  }

  private async bumpVersion(): Promise<void> {
    const next = await this.tryStore(() => this.store.incr(VERSION_KEY));
    if (next !== undefined) {
      this.invalidationPending = false;
      this.version = String(next);
      this.versionCheckedAt = Date.now();
    }
  }

  /**
   * Runs a store call; `undefined` when the store is down or the call fails.
   * While Redis is disconnected it isn't called at all (the store logs the
   * outage itself, once a minute), so requests go straight to the database.
   */
  private async tryStore<T>(call: () => Promise<T>): Promise<T | undefined> {
    if (!this.store.isAvailable()) return undefined;
    try {
      return await call();
    } catch (error) {
      this.logger.debug(`Cache store call failed: ${String(error)}`);
      return undefined;
    }
  }
}
