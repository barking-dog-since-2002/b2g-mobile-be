# Data model and mobile API contract

## Postgres (Drizzle, `src/database/schema.ts`)

### `trainings`
| Column | Type | Notes |
|---|---|---|
| `id` | uuid pk | ours |
| `wp_id` | integer unique | **sync key** |
| `slug` | text, unique among active rows | current slug; detail lookups (partial unique index `WHERE archived_at IS NULL`, because WP may reuse an archived training's slug) |
| `previous_slugs` | text[] | old slugs, so old links still resolve |
| `kind` | enum `in-person`/`live-online`/`free-webinar` | |
| `title` | text | `(CLOSED Training)` stripped |
| `status` | enum `open`/`closed`/`sold-out`/`past` | |
| `status_text` | text null | WP display text |
| `registration_open` | boolean | |
| `registration_url` | text null | "Register Now" target, as-is from WP |
| `public_path` | text | `/training/{slug}` |
| `start_date`, `end_date` | date | Pacific wall-clock |
| `start_time`, `end_time` | time null | Pacific wall-clock |
| `timezone` | text | `America/Los_Angeles` |
| `starts_at`, `ends_at` | timestamptz | real instants, for sorting and filtering |
| `multi_day` | boolean | |
| `city`, `state`, `state_code`, `venue`, `address`, `address2`, `postal_code` | text null | in-person only |
| `display_price` | text null | |
| `tickets` | jsonb | `[{ wpId, name, price, priceCents, soldOut }]` (`price` = display text) |
| `course_slugs` | text[] | matched via `filters.courses` |
| `course_names` | text[] | |
| `summary` | text null | |
| `description_html` | text null | |
| `image_url`, `image_alt`, `announcement_url` | text null | |
| `instructor` | jsonb null | `{ name, role, excerpt, imageUrl, path }` |
| `webinar` | jsonb null | `{ descriptionHtml, courses, videoEmbedUrl, certificateImageUrl, isRaffle }` |
| `wp_modified_at` | timestamptz | |
| `content_hash` | text | sha256 of normalized record |
| `last_seen_at` | timestamptz | last sync that listed it |
| `synced_at` | timestamptz | last time the row changed |
| `archived_at` | timestamptz null | null = active |
| `archive_reason` | enum `past`/`removed`/`hidden` null | |
| `created_at`, `updated_at` | timestamptz | |

Indexes: `(archived_at, starts_at)`, `kind`, `state_code`, GIN on `course_slugs`, GIN on `previous_slugs`.

### `sync_runs`
`id, started_at, finished_at, status (running|success|partial|failed), calendar_complete bool,
listed, fetched, updated, unchanged, archived, restored, failed, errors jsonb`

### `distributed_locks` (+ sequence `lock_fencing_seq`)
`key` pk, `owner`, `fencing_token` bigint, `expires_at`: lease rows for `@nestjs/locks` (the sync lock).
Expiry uses the database clock. Rows are deleted on release; tokens never reset.

Enums: `training_kind`, `training_status`, `archive_reason`, `sync_run_status`. JSON column shapes are
the TS interfaces in `schema.ts` (`TrainingTicket`, `TrainingInstructor`, `TrainingWebinar`, `SyncRunError`).
All tables have RLS enabled with no policies (this blocks Supabase's Data API).

Migrations via drizzle-kit (`drizzle/`); never edit an applied migration. Applied to Supabase:
`20261220184612_init`, `20261220185611_distributed_locks`.

## Mobile API `/v1`

Only active trainings (`archived_at IS NULL`) are returned, ordered by `starts_at`. Times are given
as Pacific display strings plus ISO instants with the Pacific offset.

`GET /v1/trainings?kind=&state=&course=&from=&to=&page=&perPage=` (perPage ≤ 50)
```json
{
  "items": [{
    "slug": "roanoke-virginia-01112027", "kind": "in-person", "title": "Roanoke, Virginia",
    "status": "open", "statusText": null,
    "startDate": "2027-01-11", "endDate": "2027-01-11", "timeText": "8:00 AM – 5:00 PM PT",
    "startsAt": "2027-01-11T08:00:00-08:00",
    "location": { "city": "Roanoke", "state": "Virginia", "stateCode": "VA" },
    "displayPrice": "$249.00", "imageUrl": "…", "instructorName": "…", "courseNames": ["…"]
  }],
  "pagination": { "page": 1, "perPage": 20, "total": 161, "totalPages": 9 }
}
```

`GET /v1/trainings/filters` → `{ kinds[], states[{label,value}], courses[{label,value}] }`, built
from active trainings in our DB.

`GET /v1/trainings/groups?limit=3` → `{ inPerson[], liveOnline[], freeWebinar[] }` (list items, from our DB).

`GET /v1/trainings/:slug` → 404 if unknown or archived. Also matches `previous_slugs`; the response
always carries the current `slug`.
```json
{
  "slug": "…", "kind": "in-person", "title": "…", "status": "sold-out", "statusText": "Sold out",
  "startDate": "…", "endDate": "…", "timeText": "…", "startsAt": "…", "endsAt": "…", "multiDay": false,
  "location": { "city": "…", "state": "…", "stateCode": "…", "venue": "…", "address": "…" },
  "registration": { "open": false, "url": "https://portal.bluetogold.com/product/…/" },
  "displayPrice": "$249.00", "tickets": [{ "name": "…", "price": "$249.00", "soldOut": true }],
  "summary": "…", "descriptionHtml": "…", "imageUrl": "…", "announcementUrl": "…",
  "instructor": { "name": "…", "role": "…", "imageUrl": "…" },
  "courses": [{ "slug": "…", "name": "…" }],
  "webinar": null,
  "shareUrl": "https://bluetogold.com/training/…"
}
```

Changing these shapes is a breaking change for the app: add fields freely, but rename or remove only
under a new version.
