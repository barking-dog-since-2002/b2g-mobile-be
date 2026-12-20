import { z } from 'zod';

/**
 * Every environment variable the app reads. Validated once at startup by
 * ConfigModule: a missing or malformed value stops the app at boot.
 */
export const envSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  PORT: z.coerce.number().int().positive().default(8000),

  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  REDIS_URL: z.url({ protocol: /^rediss?$/ }).default('redis://localhost:6379'),

  /** WordPress REST root. Dev: the local copy. Production only with explicit OK. */
  WP_BASE_URL: z.url().default('http://bluegold.local/wp-json'),
  /** Public site, for share links (`PUBLIC_SITE_URL` + training path). */
  PUBLIC_SITE_URL: z.url().default('https://bluetogold.com'),
  WP_TIMEOUT_MS: z.coerce.number().int().positive().default(60_000),

  SYNC_CRON: z.string().min(1).default('*/10 * * * *'),
  SYNC_CONCURRENCY: z.coerce.number().int().min(1).max(8).default(4),
  /** Pause after each WordPress call, per worker. */
  SYNC_REQUEST_DELAY_MS: z.coerce.number().int().min(0).default(100),
  /** Schedule the sync job at all (false for tests and API-only instances). */
  SYNC_ENABLED: z.stringbool().default(true),
  /** Run one sync right after startup. */
  SYNC_ON_BOOT: z.stringbool().default(true),

  OBSERVE_APP_KEY: z.string().optional(),
  OBSERVE_APP_SECRET: z.string().optional(),
});

export type Env = z.infer<typeof envSchema>;
