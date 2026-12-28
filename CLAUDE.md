@AGENTS.md

# b2g-mobile-be — Blue to Gold mobile BFF

Backend-for-frontend for the **Blue to Gold mobile app**. It serves **trainings** (in-person,
live online, free webinars) that come from the BlueToGold WordPress site, but mobile traffic never
touches WordPress:

```
WordPress ──(sync job, every 10 min)──▶ Postgres ──▶ Redis cache ──▶ /v1 API ──▶ Mobile app
```

A scheduled sync job (inside this Nest app) pages through the WP training calendar, fetches each
training's detail, normalizes it, upserts it into our Postgres, and archives trainings that ended or
disappeared. The mobile API reads Redis first, then Postgres.

## Non-negotiables

- **Only `src/sync/` (via `src/wordpress/`) calls WordPress.** No request handler may call WP, even on a cache/DB miss.
- **Sync key is the WP post `id`, never the slug.** Slugs change (e.g. closing a training renames it).
- **Never hard-delete trainings.** Ended or removed ones get `archived_at`; archiving only happens after a *complete* calendar pass.
- **Normalize at ingest, not per request.** Kind-specific field overloading (webinar title in `city`, etc.) is resolved in sync; the API serves clean stored data.
- **Online times are Pacific (`America/Los_Angeles`)**, as WordPress shows. **In-person hours are local to the class's city**, although WordPress labels them Pacific: show them as "local time", never convert them, and treat their `startsAt`/`endsAt` as sort values only. Store real instants (`timestamptz`) plus the Pacific wall-clock values.
- **"Register Now" uses WP's `registrationUrl` as-is** (Portal product page, or the webinar sign-up link). Never build it ourselves; hide the button when `registrationOpen` is false.
- **Every API read goes through `ResponseCache.getOrLoad()`** (in-process → Redis → Postgres). Never query
  the database from a request without it. The sync calls `invalidate()` after changing data. Redis is
  optional for correctness: the cache fails open to Postgres.
- **WP base URL comes from config (`WP_BASE_URL`).** Dev uses the local copy `http://bluegold.local/wp-json`. Never point at production (`https://portal.bluetogold.com/wp-json`) without the user's explicit OK — avoiding load on production is the reason this service exists.
- **The mobile response is our own versioned contract (`/v1/...`).** Never pass raw WP payloads through.
- **Every route needs sign-in unless marked `@Public()`** (trainings are). Email and role come from Clerk on every private request, never from the app or the token. Use `@CurrentUser()`; add `@UseGuards(StaffOnlyGuard)` for staff routes. Private answers are `private, no-store` and never go through `ResponseCache`. Never log tokens or emails.
- A failed or partial sync must never wipe data: the API keeps serving the last good copy.

## Stack

NestJS 12 (ESM — relative imports end in `.js`) · PostgreSQL on **Supabase** + Drizzle 1.0 rc (`@nestjs/drizzle`, `pg` driver) · Redis via
`ioredis` behind our own `ResponseCache` (not `@nestjs/cache-manager`: we need per-layer TTLs, version-based
invalidation and fail-open on Redis errors) · `@nestjs/schedule` for the sync job + `@nestjs/locks` so only one instance syncs ·
`@nestjs/resilience` for WP timeouts/retries · `@nestjs/config` · Vitest. Check the installed
`nestjs-*` skills before adding any of these.

## Database

- Schema: `src/database/schema.ts`. Migrations: `drizzle/` (generated, committed; never edit an applied one).
- After a schema change: `npm run db:generate -- --name=<what>`, read the SQL, then `npm run db:migrate`.
- The app uses Supabase's **transaction pooler** (`DATABASE_URL`, port 6543): don't use named prepared
  statements (`.prepare('name')`). Migrations use `MIGRATION_DATABASE_URL` (session pooler, port 5432).
- Every table is created with `pgTable.withRLS(...)`: RLS with no policies blocks Supabase's public Data
  API. The app connects as the owner, so it is unaffected. Keep this for new tables.
- Migrations run as a release step, never at app boot.
- Tests use PGlite with the real migrations (`src/test-support/test-database.ts`); no Docker needed.
  E2E (`test/`) boots `AppModule` with PGlite and `FakeCacheStore` overriding the DB and Redis.
  WP fixtures: `src/test-support/fixtures.ts`.
- Dates and times use `Temporal` (built into Node 26; `esnext.temporal` lib in tsconfig), never fixed offsets.

## Layout (✓ = exists)

| Path | Responsibility |
|---|---|
| `src/config/` ✓ | Env validation (`env.ts`, Zod), served by `ConfigService<Env, true>` |
| `src/database/` ✓ | Drizzle schema, `DatabaseModule`, `Database` type |
| `src/wordpress/` ✓ | `WordPressClient` (timeout + retries via `@nestjs/resilience`), Zod schemas for raw WP responses, real fixtures (no business logic) |
| `src/sync/` ✓ | `SyncService` (calendar pass, detail pass, archiving, run log), `training.normalizer.ts` (pure, WP → row), `SyncRepository` (all SQL), `SyncScheduler` (cron + boot run), `sync-once.ts` (CLI). Cache invalidation: pending the API |
| `src/trainings/` ✓ | `/v1/trainings` API: controller (HTTP only), service (cache + mapping), repository (queries), mapper (row → response), Zod query schemas |
| `src/auth/` ✓ | Clerk sign-in: `ClerkAuth` provider for `@nestjs/authentication` (token check + user lookup), `StaffOnlyGuard` |
| `src/me/` ✓ | `/v1/me`: the signed-in user |
| `src/legal/` ✓ | `/privacy`: the app's privacy policy as a public web page (the App Store links to it). A draft until `PRIVACY_LAST_UPDATED` is set |
| `src/cache/` ✓ | `ResponseCache` (two-tier, single-flight, version-based invalidation), `RedisCacheStore` (ioredis, fail-fast) |
| `src/common/` ✓ | `pacific-time.ts` (Temporal helpers), `SchemaPipe` (Zod validation of a whole query object), `openapi.ts` (Swagger entries generated from the Zod schemas: document a route with `@ApiQueryFrom` / `openApiSchema`, never hand-written shapes) |
| `src/health/` | Liveness/readiness (DB, Redis, age of last successful sync) |

## Env vars

See `.env.example`. `DATABASE_URL`, `MIGRATION_DATABASE_URL` (drizzle-kit only), `REDIS_URL`, `CACHE_TTL_SECONDS` (900) / `CACHE_LOCAL_TTL_MS` (60000) / `CACHE_LOCAL_MAX_ENTRIES` (1000), `WP_BASE_URL`, `PUBLIC_SITE_URL` (`https://bluetogold.com`, for share
links), `SYNC_CRON` (default `*/10 * * * *`), `SYNC_CONCURRENCY` (default 4), `SYNC_REQUEST_DELAY_MS` (default 100), `SYNC_ENABLED` / `SYNC_ON_BOOT` (default true), `WP_TIMEOUT_MS`
(default 60000 — the local copy is slow), `PORT` (`src/main.ts` defaults to 8000), `DOCS_ENABLED` (Swagger UI at `/docs`; default on except in production), `CORS_ORIGINS` (comma-separated web origins for the app's browser build; empty = no CORS), `CLERK_SECRET_KEY` (server only; empty = private routes answer 503), `CLERK_JWT_KEY` (optional public key, avoids a network call), plus `OBSERVE_*` (see AGENTS.md).

## Commands

`npm run start:dev` · `npm test` · `npm run test:e2e` · `npm run lint` · `npm run build` ·
`npm run sync:once` (one real sync, then exit) · `npm run db:generate` · `npm run db:migrate` · `npm run db:check` · `npm run db:studio` ·
`docker compose up --build` (Redis + migrations + app in containers; `Dockerfile` targets `migrate` and `runtime`) · `docker compose up -d redis` (Redis only, for `start:dev`) · add `-f docker-compose.yml -f docker-compose.local-db.yml` for an offline Postgres · production: `docker-compose.prod.yml` + `Caddyfile` (HTTPS), steps in [docs/deployment.md](docs/deployment.md)

## Read these when relevant (not loaded by default)

- [docs/architecture.md](docs/architecture.md) — sync algorithm, freshness, archiving, caching, failure handling. Read before touching `src/sync/`, caching, or scheduling.
- [docs/wordpress-source.md](docs/wordpress-source.md) — which WP endpoints we call, normalization rules, quirks. Read before touching `src/wordpress/` or the normalizer.
- [docs/work/training-api.md](docs/work/training-api.md) — full WP training API field reference (source of truth for raw fields).
- [docs/data-model.md](docs/data-model.md) — DB tables and the mobile `/v1` response contract. Read before changing schema, migrations, or API responses.
- [docs/mobile-api-guide.md](docs/mobile-api-guide.md) — how the mobile app consumes `/v1` (for app developers). Update it with any change to the API.

Keep these docs current when a decision in them changes.
