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
| `start_time`, `end_time` | time null | Wall-clock: local to the city in person, Pacific online |
| `timezone` | text | `America/Los_Angeles` |
| `starts_at`, `ends_at` | timestamptz | real instants, for sorting and filtering |
| `multi_day` | boolean | |
| `city`, `state`, `state_code`, `venue`, `address`, `address2`, `postal_code` | text null | in-person only |
| `display_price` | text null | |
| `tickets` | jsonb | `[{ wpId, name, price, priceCents, soldOut }]` (`price` = display text) |
| `course_slugs` | text[] | matched slugs of `courses`, for the indexed course filter |
| `courses` | jsonb | `[{ name, slug }]`: every course in WP order; `name` is the calendar's canonical name when matched; `slug` null when unmatched |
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
`20261220184612_init`, `20261220185611_distributed_locks`, `20261220191722_training_courses`.

## Mobile API `/v1`

Implemented in `src/trainings/` and covered by `test/trainings.e2e-spec.ts`. Lists only show active trainings
(`archived_at IS NULL`) that haven't ended (`end_date >= today`, Pacific), ordered by `starts_at`. Times are
given as display strings (in person: local to the city; online: Pacific) plus ISO values with the Pacific offset,
which are exact moments for online classes only. Every read goes through the
response cache (docs/architecture.md → Caching).

The response types are Zod schemas in `src/trainings/trainings.schemas.ts`; the OpenAPI document (Swagger UI at
`/docs`, JSON at `/docs-json`) is generated from them, so a change to a schema changes the types and the docs together.

Query validation: `q` = search, ≤ 100 chars and ≤ 8 words; every word must appear (substring, any case,
curly/straight apostrophes alike) in title, city, state, state code, venue, instructor name, course names or
summary; blank = no search; results keep start order; `%`/`_` are literal. `kind` ∈ in-person | live-online | free-webinar; `state` = two-letter code (any case);
`course` = course slug; `from`/`to` = `YYYY-MM-DD` on the start date, `from <= to`; `page` 1–1000 (default 1);
`perPage` 1–50 (default 20). Invalid → `400 { statusCode, message: string[], error }`.

`GET /v1/trainings?q=&kind=&state=&course=&from=&to=&page=&perPage=` (perPage ≤ 50)
```json
{
  "items": [{
    "slug": "roanoke-virginia-01112027", "kind": "in-person", "title": "Roanoke, Virginia",
    "status": "open", "statusText": null,
    "startDate": "2027-01-11", "endDate": "2027-01-11", "timeText": "8:00 AM – 6:00 PM local time",
    "startsAt": "2027-01-11T08:00:00-08:00",
    "location": { "city": "Roanoke", "state": "Virginia", "stateCode": "VA" },
    "displayPrice": "$249.00", "imageUrl": "…", "instructorName": "…", "courseNames": ["…"]
  }],
  "pagination": { "page": 1, "perPage": 20, "total": 161, "totalPages": 9 }
}
```

`GET /v1/trainings/filters` → `{ kinds[], states[{label,value}], courses[{label,value}] }`, built
from active trainings in our DB.

`GET /v1/trainings/groups?limit=3` (1–12) → `{ inPerson[], liveOnline[], freeWebinar[] }`: the first list items of each kind.

`GET /v1/trainings/:slug` → `404 { statusCode: 404, message: "Training not found", error: "Not Found" }` if unknown,
malformed or archived. Also matches `previous_slugs`; the response
always carries the current `slug`.
```json
{
  "slug": "…", "kind": "in-person", "title": "…", "status": "sold-out", "statusText": "Sold out",
  "startDate": "…", "endDate": "…", "timeText": "…", "startsAt": "…", "endsAt": "…", "multiDay": false,
  "location": { "city": "…", "state": "…", "stateCode": "…", "venue": "…", "address": "…", "address2": null, "postalCode": null },
  "registration": { "open": false, "url": "https://portal.bluetogold.com/product/…/" },
  "displayPrice": "$249.00", "tickets": [{ "name": "…", "price": "$249.00", "soldOut": true }],
  "summary": "…", "descriptionHtml": "…", "imageUrl": "…", "imageAlt": null, "announcementUrl": "…",
  "instructor": { "name": "…", "role": "…", "excerpt": "…", "imageUrl": "…" },
  "courses": [{ "slug": "…", "name": "…" }],
  "webinar": null,  // free webinars: { descriptionHtml, videoEmbedUrl, certificateImageUrl, isRaffle }
  "shareUrl": "https://bluetogold.com/training/…"
}
```

Changing these shapes is a breaking change for the app: add fields freely, but rename or remove only
under a new version.
