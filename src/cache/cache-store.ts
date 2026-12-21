import { Injectable, Logger, type OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';
import type { Env } from '../config/env.js';

/** The shared cache the app needs: three Redis commands. A fake replaces it in tests. */
export interface CacheStore {
  /** False while disconnected: callers skip the store instead of waiting for an error. */
  isAvailable(): boolean;
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
  incr(key: string): Promise<number>;
}

export const CACHE_STORE = Symbol('CACHE_STORE');

/**
 * Redis through ioredis, tuned to fail fast: while Redis is down, commands
 * reject at once (no offline queue) instead of piling up, so the cache layer
 * can fall back to the database. The client keeps reconnecting in the
 * background.
 */
@Injectable()
export class RedisCacheStore implements CacheStore, OnApplicationShutdown {
  private readonly logger = new Logger(RedisCacheStore.name);
  private readonly redis: Redis;
  private lastErrorLog = 0;

  constructor(config: ConfigService<Env, true>) {
    this.redis = new Redis(config.get('REDIS_URL', { infer: true }), {
      enableOfflineQueue: false,
      maxRetriesPerRequest: 1,
      connectTimeout: 2_000,
      commandTimeout: 1_000,
      retryStrategy: (attempt) => Math.min(attempt * 500, 10_000),
    });
    this.redis.on('ready', () => this.logger.log('Redis connected'));
    this.redis.on('error', (error) => {
      // Reconnect attempts emit an error each; log at most once a minute.
      if (Date.now() - this.lastErrorLog > 60_000) {
        this.lastErrorLog = Date.now();
        this.logger.warn(
          `Redis unavailable, serving from local cache and database: ${describe(error)}`,
        );
      }
    });
  }

  isAvailable(): boolean {
    return this.redis.status === 'ready';
  }

  get(key: string): Promise<string | null> {
    return this.redis.get(key);
  }

  async set(key: string, value: string, ttlSeconds: number): Promise<void> {
    await this.redis.set(key, value, 'EX', ttlSeconds);
  }

  incr(key: string): Promise<number> {
    return this.redis.incr(key);
  }

  async onApplicationShutdown(): Promise<void> {
    this.redis.disconnect();
  }
}

/** Connection errors can be an AggregateError with an empty message (IPv4 + IPv6). */
function describe(error: Error & { code?: string }): string {
  return error.message || error.code || error.name;
}
