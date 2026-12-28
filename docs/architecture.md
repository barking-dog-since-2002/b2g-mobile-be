# Architecture

## Components

```
┌──────────────────────────────┐
│ Main website (WordPress)     │  portal.bluetogold.com  (dev: bluegold.local)
└──────────────┬───────────────┘
               │ HTTP pull, every SYNC_CRON (10 min)
┌──────────────▼───────────────────────────────────────────┐
│ b2g-mobile-be (one NestJS app)                           │
│                                                          │
│  Sync job (src/sync) ──upsert/archive──▶ Postgres        │
│   @nestjs/schedule                     (source of truth  │
│   @nestjs/locks                         for the app)     │
│        │ invalidate                         ▲ miss       │
│        ▼                                    │            │
│  Redis (cache) ◀──── read-through ──── API layer (BFF)   │
│                                        src/trainings /v1 │
└────────────────────────────────────────▲─────────────────┘
                                         │ HTTPS JSON
                               ┌─────────┴────────┐
                               │ Mobile app       │
                               └──────────────────┘
```

| Component | Job | Must not |
|---|---|---|
| Sync job | Pull from WP, normalize, upsert, archive, invalidate cache, log the run | Serve requests |
| Postgres | Durable copy of normalized trainings (active + archived) and sync history | Hard-delete trainings |
| Redis | Cache API responses | Be the only copy of anything |
| API layer | Shape data for mobile, cache-aside reads | Call WordPress |

The sync job runs in the same process as the API for the beta. Keep `SyncService` free of
HTTP-request concerns so it can move to its own entrypoint (`src/worker.ts`) later without changes.

## Freshness

Requirement: sold-out / closed / price changes visible in the app within ~10 minutes.

- WP caches every response for **10 minutes**, so syncing more often than that only re-reads cached
  data. Sync runs every 10 minutes.
- The calendar does **not** show sold-out status, prices or tickets, and has no `modified` field. Only
  the detail endpoint has them. So **every sync fetches the detail of every active training** (~160
  calls). Measured against the local copy (Dec 2026): a full first run took **~7.5 min** (uncached
  calendar pages ~25 s each, details ~3 s each, concurrency 4); the next run, with WP's cache warm,
  took **~2 min**. That fits the 10-minute interval, and a
  run never overlaps the next (lock + `waitForCompletion`), but there is little headroom. Production
  speed is unknown; check `sync_runs` durations before tightening the interval.
- Worst case end to end is WP cache (10 min) + sync interval (10 min) ≈ **20 min**. Getting under 10 min
  needs a WP-side change (a cache-bypass parameter or a webhook on save). Not in scope for the beta.

## Sync algorithm (per tick)

1. Acquire lock `sync:trainings` (`@nestjs/locks`, ttl 2 min, renewed while the run lasts). If held,
   skip this tick (a run never overlaps the next). The lock store is the `distributed_locks` lease table
   (`src/database/postgres-lock.store.ts`), not advisory locks: Supabase's transaction pooler doesn't
   keep a session on one connection.
2. Insert a `sync_runs` row (`status=running`).
3. **Calendar pass:** `GET /training-calendar?per_page=24&page=N` for N = 1..`total_pages` from the
   first response. **Stop at `total_pages`.** A page past the end returns the last page again, so never
   loop "until empty". Dedupe items by `id`. Keep `filters` (state and course label→value maps) for normalization.
   - The pass is **complete** only if every page returned 200. Record this on the run.
   - Page 1 fails → the run is `failed` and nothing else happens (nothing is known about the list).
4. **Detail pass:** for every calendar `id`, `GET /events/{slug}` with concurrency `SYNC_CONCURRENCY`
   and a short delay between calls. Each training is isolated: one failure doesn't stop the others.
   - 200 → normalize (see [wordpress-source.md](wordpress-source.md)) and compute `contentHash`. Upsert
     on `wp_id` only if the hash changed; always set `last_seen_at`. If the slug changed, append the old
     one to `previous_slugs`.
     If another *active* row holds the same slug, it is stale (WP reused the slug) and is archived
     `removed` in the same transaction.
   - 404 while listed → counted `failed`, not inserted. It drops out of the calendar soon and is then
     archived by step 5.
   - Timeout/5xx/408/429 → retry twice with backoff (`@nestjs/resilience`); then count as `failed` and
     keep the stored row untouched. Invalid payloads (Zod) are not retried.
5. **Archive** (only if the calendar pass was complete):
   - Active rows whose `wp_id` was not in the calendar: if their Pacific `end_date` is before today →
     archive `past` with no call. Otherwise call `GET /events/{slug}` once to confirm: 404 (or another
     training's id) → `removed`; `status: past` → `past`; still returned → `hidden` (WP hides
     trainings tagged `hidden` from lists).
   - Archived rows that reappear in the calendar → un-archive (`archived_at = null`).
6. If anything changed (`changedSlugs` not empty), `ResponseCache.invalidate()` retires every cached
   API response (see Caching). Data changes at most every 10 minutes and there are ~160 trainings, so
   dropping everything is simpler than tracking which keys a change affects.
7. Finish the `sync_runs` row: `complete`, counts (`listed`, `fetched`, `updated`, `unchanged`,
   `archived`, `restored`, `failed`), errors, duration. Release the lock.

**Scheduling** (`src/sync/sync.scheduler.ts`): a `CronJob` registered from validated config
(`SYNC_CRON`, Pacific time zone, `waitForCompletion`), plus one run at startup (`SYNC_ON_BOOT`).
`SYNC_ENABLED=false` turns both off (tests, API-only instances). `npm run sync:once` runs one sync
through the same code path and lock, then exits.

**Load on WordPress:** about 7 + 160 calls per 10 min, roughly 0.3 requests per second, mostly served
from WP's own cache. Keep concurrency low; this is the main cost the BFF imposes on production.

## Caching

`src/cache/response-cache.service.ts`, used by every API read (`TrainingsService`). It caches the
final response objects, so a hit also skips mapping:

```
request → in-process LRU (per instance, 60 s) → Redis (shared, 15 min) → Postgres
```

- **Keys:** `b2g:v2:g{version}:{key}`, where `{key}` is e.g. `trainings:list:{pacificToday}:{sorted query}`,
  `trainings:filters:{pacificToday}`, `trainings:groups:{pacificToday}:{limit}` or
  `trainings:detail:{slug}`. Lists include today's date because trainings drop out after their end date.
  Parameter order doesn't matter (the query is validated, then serialized in sorted order).
- **Invalidation by version:** `invalidate()` runs `INCR b2g:data-version`. Every key embeds the version,
  so all old keys are retired at once with no key scanning, and they expire by TTL. Each instance re-reads
  the version at most every 5 s, so other instances see a change within 5 s.
- **Request bursts:** a local hit never reaches Redis or Postgres. Concurrent misses for one key share a
  single load (single flight). "Not found" (`null`) is cached too, so spamming a bad slug stays off the
  database. A malformed slug is answered 404 before any lookup.
- **Redis down:** ioredis is set to fail fast (no offline queue, 1 s command timeout). The cache falls back to
  the local cache and Postgres and logs at most once a minute. A missed invalidation is retried when Redis
  answers again. Redis is never required for correctness.
- **HTTP:** responses carry `Cache-Control: public, max-age=60` (filters: 300), so the app and any CDN can
  reuse them as well.
- Bump the `v2` in the key prefix when a cached response's shape or wording changes.

## Failure behaviour

| Situation | Result |
|---|---|
| WP down (calendar page 1 fails) | Run `failed`; nothing written; API keeps serving |
| A later calendar page fails | Run `partial`; listed trainings still refreshed; **no archiving** |
| Some detail calls fail | Those rows keep their last good data; run marked `partial` |
| Malformed payload | Zod validation fails → that training is skipped and logged |
| Training missing from a complete calendar pass | Confirmed with a detail call, then archived (never deleted) |
| Two instances tick together | The lock ensures one sync |
| Local copy goes stale | The export never gains new trainings and "upcoming" uses the real date, so the list shrinks daily. Refresh the export or use seed data for tests |

## Later (not for the beta)

- A WP webhook or cache-bypass parameter to get below 10-minute freshness.
- Image proxy or CDN for WP media URLs.
- User features on archived data ("my trainings").
