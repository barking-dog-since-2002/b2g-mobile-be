# WordPress source: how we use it

Raw field reference: [work/training-api.md](work/training-api.md) (Blue to Gold Headless API
plugin 1.18.0). This file covers only **what we call, how we normalize, and quirks**.

| Env | Base URL |
|---|---|
| Local copy (dev default) | `http://bluegold.local/wp-json` |
| Production | `https://portal.bluetogold.com/wp-json`. Use it only with the user's explicit OK |

Public, unauthenticated, read-only `GET`s, JSON.

## Endpoints we call

| Endpoint | When |
|---|---|
| `GET /btg-headless/v1/training-calendar?per_page=24&page=N` | Every sync, all pages: the full list of active trainings + `filters` |
| `GET /btg-headless/v1/events/{slug}` | Every sync, for every listed training; also to confirm a removal |

We do **not** call `training-groups` or `events` (the list). The home-screen groups are built from
our own DB.

## Normalization rules (in `src/sync/`, unit-tested with real payload fixtures)

Validate each raw payload with a Zod schema in `src/wordpress/` first.

**Identity**
- `wpId` = `id`. This is the sync key. `slug` changes over time; keep old ones in `previous_slugs`.
- `kind` ∈ `in-person | live-online | free-webinar`. Reject anything else.

**Title**
- Use the detail `title`. Strip a trailing `(CLOSED Training)` (any case); `status` already says closed.
  Titles are already entity-decoded and may contain typographic characters (`Coeur d’Alene`); keep them.
- Free webinars: the detail `courses` is empty, and the related courses are in `webinarCourses`.
- Never use the calendar `city` as a title. A training whose detail fails is not inserted.

**Dates and times** (all Pacific unless a value has an offset)
- **Exception:** in-person hours are local to the class's city, although WordPress labels them Pacific
  (confirmed 2026-12-29). They are stored as given and shown as "local time". Their `startsAt`/`endsAt`
  are therefore only good for sorting.
- Store `startDate`/`endDate` (`date`) and `startTime`/`endTime` (`time`) exactly as WP gives them, plus
  `timezone`.
- Compute `startsAt`/`endsAt` (`timestamptz`): for webinars use `startAt`/`endAt` (they carry an
  offset). For other kinds, combine date + time in `timezone` using a tz library (e.g. `date-fns-tz` or
  Luxon), never a fixed `-08:00` (DST).
- Webinar `endAt` is usually a real end time (e.g. 10:00 → 11:30) but can equal `startAt`. Don't
  invent a duration; just store it.
- Empty `startTime`/`endTime` → `null`; then `startsAt` is the start of the start date (Pacific) and
  `endsAt` is the end of the end date (Pacific).

**Location** (in-person only; `null` for other kinds)
- `city`, `state` (full name), `stateCode` (map the full name through calendar
  `filters.states` label→value), `venue`, `address`, `address2`, `postalCode`. Empty strings → `null`.
- Webinars: `venue` holds date/time text and `city` holds the title, so ignore both.
  Live online: `address` is like `LIVE via Zoom`, so store nothing as a location.

**Status and registration**
- `status` ∈ `open | closed | sold-out | past`, from the detail only (the calendar's `availability`
  shows only `Closed`).
- `statusText` = detail `availability` (display text, may be empty).
- `registrationOpen`, `registrationUrl`: store as-is. `registrationUrl` is what "Register Now" opens
  (Portal product page, e.g. `https://portal.bluetogold.com/product/roanoke-virginia-01112027/`, or the
  webinar sign-up link). Never construct it from the slug. Empty → `null`.
- `publicUrl` = `PUBLIC_SITE_URL` + `path`, used for sharing (the bluetogold.com page).

**Price and tickets**
- `displayPrice` is display text only (`Free`, `$249.00`, `$199.00–$249.00`, empty). Store as-is.
- `tickets`: `[{ wpId, name, priceCents: Math.round(priceValue * 100), soldOut: availability === 'Sold out' }]`.
  Empty for webinars and closed trainings. Seat counts are not exposed.

**Courses**
- The detail `courses` holds names whose capitalization differs from the course pages. Map each name
  to a slug through calendar `filters.courses`, matching case-insensitively with whitespace trimmed.
  Store `courses` as `[{ name, slug }]` (canonical calendar name and slug when matched, else WP's name and
  `null`) plus `courseSlugs` (matched only, for filtering). Log unmatched names; don't drop them.

**Content**
- `summary`: plain text (entities already decoded by WP).
- `description`, `webinarDescription`: HTML. Store as-is; the app renders it.
- `image`, `imageAlt`, `trainingAnnouncementUrl` (flyer PDF), `instructor{name, role, excerpt, image, path}`:
  empty strings → `null`.
- Webinar-only fields → a `webinar` object (`descriptionHtml`, `courses`, `videoEmbedUrl`,
  `certificateImageUrl`, `isRaffle`), `null` for other kinds.
- Ignore `seoTitle`, `seoDescription`, `countdownAt` (use `startsAt`).

**Change detection**
- `contentHash` = SHA-256 of the normalized record (stable key order). WP `modified` is stored but
  is not enough on its own: ticket sell-outs may not bump it.

## Quirks

- Optional fields can be `null` although the doc says otherwise (seen: `"instructor": null` on PLAC
  trainings). The Zod schemas turn null/missing optional fields into "" / [] / false.
- Once registration closes, WP replaces `city` with the full title (`Coeur d’Alene, Idaho (CLOSED Training)`).
  `cityName()` drops the marker and a trailing `, <state>` (only that state's name: `Iowa City` stays).
- Unknown slug → `404 {"message":"Training event not found."}`. Bad parameter → `400 rest_invalid_param`.
- A page past the end returns the **last page**, not an empty one.
- WP caches responses for 10 minutes.
- Lists include trainings through their **end date** (Pacific), so a training that started days ago
  can still be listed (e.g. a multi-day one).
- Local copy: an uncached calendar call took **~25 s** and a detail call ~3 s. Use `WP_TIMEOUT_MS` ≥ 60 s.
- Local copy URLs (images, `url`, **`registrationUrl`**, e.g.
  `http://bluegold.local/product/roanoke-virginia-01112027`) point at `bluegold.local`, which a phone
  can't reach. Production points at `portal.bluetogold.com`. Don't rewrite them in code; test
  "Register Now" against production data or accept dead links in dev.
