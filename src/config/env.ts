import { z } from 'zod';

/** Optional setting where an empty value (`KEY=`) means unset. */
const optionalText = <T extends z.ZodType>(schema: T) =>
  z.preprocess(
    (value) =>
      typeof value === 'string' && value.trim() === '' ? undefined : value,
    schema.optional(),
  );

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

  /** Redis TTL of a cached API response. Invalidation, not TTL, keeps data fresh. */
  CACHE_TTL_SECONDS: z.coerce.number().int().positive().default(900),
  /** In-process cache TTL per instance (absorbs request bursts before Redis). */
  CACHE_LOCAL_TTL_MS: z.coerce.number().int().positive().default(60_000),
  CACHE_LOCAL_MAX_ENTRIES: z.coerce.number().int().positive().default(1_000),

  /** Serve Swagger UI at /docs. Default: on, except in production. */
  DOCS_ENABLED: z.stringbool().optional(),
  /**
   * Web origins allowed to call the API from a browser (the app's web build),
   * comma-separated, e.g. `http://localhost:8081,https://app.bluetogold.com`.
   * Empty: no CORS headers. Native iOS/Android apps don't need it.
   */
  CORS_ORIGINS: z
    .string()
    .default('')
    .transform((value) =>
      value
        .split(',')
        .map((origin) => origin.trim().replace(/\/$/, ''))
        .filter(Boolean),
    )
    .pipe(
      z.array(
        z
          .string()
          .regex(
            /^https?:\/\/[^/\s]+$/,
            'must be an origin like https://app.example.com',
          ),
      ),
    ),

  /**
   * Clerk (sign-in). Secret: server only. Unset: public routes work, private
   * routes answer 503.
   */
  CLERK_SECRET_KEY: optionalText(
    z
      .string()
      .regex(/^sk_(test|live)_/, 'must start with sk_test_ or sk_live_'),
  ),
  /** Clerk's JWKS public key (PEM). Optional: checks tokens without a network call. */
  CLERK_JWT_KEY: optionalText(z.string()),

  OBSERVE_APP_KEY: z.string().optional(),
  OBSERVE_APP_SECRET: z.string().optional(),
});

export type Env = z.infer<typeof envSchema>;
