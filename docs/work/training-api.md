# Pulling trainings from WordPress

How to read Blue to Gold trainings (scheduled classes and free webinars) from the WordPress site, and what each field means.

Checked against the live site on December 21, 2026 (Blue to Gold Headless API plugin version 1.18.0).

## The basics

|                 |                                                                                                                                                                                                 |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Live base URL   | `https://portal.bluetogold.com/wp-json`                                                                                                                                                         |
| Local base URL  | `http://bluegold.local/wp-json` (LocalWP copy)                                                                                                                                                  |
| Authentication  | None. All training endpoints are public, read-only `GET` requests.                                                                                                                              |
| Format          | JSON                                                                                                                                                                                            |
| Which trainings | Published, upcoming trainings only. A training stays listed through its end date, using Pacific time (`America/Los_Angeles`). Trainings tagged `hidden` in WordPress are left out of the lists. |
| Caching         | WordPress caches each response for 10 minutes, so a change in WordPress can take up to 10 minutes to appear.                                                                                    |

In this repo, only the sync workers call these endpoints (see ADR-0001). The mobile app never calls WordPress directly.

## Which endpoint to use

| Endpoint                                 | Returns                                                                       | Use it for                         |
| ---------------------------------------- | ----------------------------------------------------------------------------- | ---------------------------------- |
| `GET /btg-headless/v1/training-calendar` | Upcoming trainings, oldest first, with filters and pages                      | Syncing the full training list     |
| `GET /btg-headless/v1/events/{slug}`     | One training with full details: price, tickets, registration link, instructor | Syncing each training's detail     |
| `GET /btg-headless/v1/training-groups`   | A few upcoming trainings in each type                                         | A home screen preview              |
| `GET /btg-headless/v1/events`            | Upcoming in-person trainings only, in a shorter format                        | Not needed if you use the calendar |

A full sync is: page through `training-calendar` to get every slug, then call `events/{slug}` for each one.

## 1. Training calendar

```
GET /btg-headless/v1/training-calendar
```

### Query parameters

All are optional.

| Parameter    | Example                  | Notes                                                                  |
| ------------ | ------------------------ | ---------------------------------------------------------------------- |
| `page`       | `1`                      | Page number. Defaults to 1. A page past the end returns the last page. |
| `per_page`   | `24`                     | 1 to 24. Defaults to 9. Larger values are capped at 24.                |
| `event_type` | `in-person`              | `in-person`, `live-online` or `free-webinar`                           |
| `course`     | `advanced-traffic-stops` | A course value from `filters.courses`                                  |
| `state`      | `VA`                     | Two-letter state code. Only in-person trainings have a state.          |
| `date_from`  | `2027-01-01`             | Start date on or after this date                                       |
| `date_to`    | `2027-03-31`             | Start date on or before this date                                      |

Example:

```
GET https://portal.bluetogold.com/wp-json/btg-headless/v1/training-calendar?event_type=in-person&state=VA&page=1&per_page=24
```

### Response

```json
{
  "items": [ ... ],
  "pagination": { "page": 1, "per_page": 24, "total": 161, "total_pages": 7 },
  "filters": {
    "states": [{ "label": "Alabama", "value": "AL" }],
    "courses": [{ "label": "Advanced Criminal Investigations", "value": "advanced-criminal-investigations" }],
    "event_types": ["in-person", "live-online", "free-webinar"]
  }
}
```

`filters` lists only the states, courses and types that currently have upcoming trainings, whatever filters you sent. Use it to build filter menus.

### Fields in each item

| Field          | Type          | Example                                                   | Notes                                                                                                                      |
| -------------- | ------------- | --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `id`           | number        | `231116`                                                  | WordPress post ID. Stable; use it as the sync key.                                                                         |
| `slug`         | string        | `roanoke-virginia-01112027`                               | Use it to call `events/{slug}`                                                                                             |
| `path`         | string        | `/training/roanoke-virginia-01112027`                     | Page path on the public site. Add it to `https://bluetogold.com` for the training's page.                                  |
| `kind`         | string        | `in-person`                                               | `in-person`, `live-online` or `free-webinar`                                                                               |
| `start`        | string        | `2027-01-11`                                              | Start date, `YYYY-MM-DD`                                                                                                   |
| `end`          | string        | `2027-01-11`                                              | End date. Same as `start` for one-day trainings.                                                                           |
| `city`         | string        | `Roanoke`                                                 | For in-person trainings, the city. For free webinars, the webinar's title. There is no separate `title` field in the list. |
| `state`        | string        | `Virginia`                                                | Full state name, in-person only. Empty for other types.                                                                    |
| `venue`        | string        | `Kootenai County Sheriff's Office`                        | For free webinars, this holds the date and time text instead, such as `Thursday, January 7, 2027 \| 10:00 AM Pacific`.     |
| `address`      | string        | `5500 N Government Wy., Coeur d'Alene, ID 83815`          | For live online trainings, usually something like `LIVE via Zoom`                                                          |
| `price`        | string        | `Free`                                                    | Only filled in for free webinars. For paid prices, use `displayPrice` from the detail endpoint.                            |
| `availability` | string        | `Closed`                                                  | `Closed` or empty. Shows only closed trainings, not sold-out ones. Use the detail endpoint's `status` for that.            |
| `url`          | string        | `https://portal.bluetogold.com/training/...`              | The training's page on Portal                                                                                              |
| `image`        | string        | `https://portal.bluetogold.com/wp-content/uploads/...jpg` | Featured image URL                                                                                                         |
| `instructor`   | string        | `Anthony Bandiero`                                        | Instructor name only                                                                                                       |
| `time`         | string        | `8:00 AM`                                                 | Start time, ready to display, in Pacific time                                                                              |
| `description`  | string (HTML) | `<p><strong>Mastering Search &amp; Seizure</strong>...`   | Cleaned HTML from WordPress. Strip or render it as HTML.                                                                   |
| `summary`      | string        | `Mastering Search & Seizure Wednesday, ...`               | Plain-text excerpt                                                                                                         |
| `countdownAt`  | string        | `2027-01-07T18:00:00+00:00`                               | Free webinars only: start time in UTC, for a countdown. Empty for other types.                                             |

## 2. One training

```
GET /btg-headless/v1/events/{slug}
```

`{slug}` is lowercase letters, numbers and hyphens. An unknown slug returns `404` with `{"message":"Training event not found."}`.

Example:

```
GET https://portal.bluetogold.com/wp-json/btg-headless/v1/events/roanoke-virginia-01112027
```

### Fields

**Identity and links**

| Field      | Type   | Example                               | Notes                                                                  |
| ---------- | ------ | ------------------------------------- | ---------------------------------------------------------------------- |
| `id`       | number | `211129`                              | WordPress post ID                                                      |
| `slug`     | string | `roanoke-virginia-01112027`           |                                                                        |
| `path`     | string | `/training/roanoke-virginia-01112027` | Add it to `https://bluetogold.com` for the public training page        |
| `title`    | string | `Roanoke, Virginia`                   | Full title. Closed trainings include `(CLOSED Training)` in the title. |
| `kind`     | string | `in-person`                           | `in-person`, `live-online` or `free-webinar`                           |
| `modified` | string | `2026-07-16T13:23:22+00:00`           | Last changed in WordPress. Useful for detecting changes during a sync. |

**Dates and times**

| Field       | Type    | Example                     | Notes                                                          |
| ----------- | ------- | --------------------------- | -------------------------------------------------------------- |
| `start`     | string  | `2027-01-11`                | `YYYY-MM-DD`                                                   |
| `end`       | string  | `2027-01-11`                | Same as `start` for one-day trainings                          |
| `startTime` | string  | `08:00:00`                  | `HH:MM:SS`, in `timezone`                                      |
| `endTime`   | string  | `17:00:00`                  | `HH:MM:SS`, in `timezone`                                      |
| `timezone`  | string  | `America/Los_Angeles`       | Time zone for `startTime` and `endTime`                        |
| `multiDay`  | boolean | `false`                     | `true` when `start` and `end` differ                           |
| `startAt`   | string  | `2027-01-07T10:00:00-08:00` | Free webinars only: full start date and time. Empty otherwise. |
| `endAt`     | string  | `2027-01-07T10:00:00-08:00` | Free webinars only                                             |

**Status and registration**

| Field              | Type    | Example                                                           | Notes                                                                                                              |
| ------------------ | ------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `status`           | string  | `open`                                                            | `open`, `closed`, `sold-out` or `past`                                                                             |
| `availability`     | string  | `Sold out`                                                        | Display text: `Registration closed`, `Past training`, `Sold out`, or empty when open                               |
| `registrationOpen` | boolean | `true`                                                            | Whether to show a register button                                                                                  |
| `registrationUrl`  | string  | `https://portal.bluetogold.com/product/roanoke-virginia-01112027` | Paid trainings: the booking page on Portal. Free webinars: the webinar's sign-up link, such as Zoom. Can be empty. |
| `displayPrice`     | string  | `$249.00`                                                         | `Free`, one price, a range such as `$199.00–$249.00`, or empty when there are no tickets                           |
| `tickets`          | array   | see below                                                         | Ticket options. Empty for free webinars and closed trainings.                                                      |

Each ticket:

| Field          | Type   | Example                                                |
| -------------- | ------ | ------------------------------------------------------ |
| `id`           | number | `191817`                                               |
| `name`         | string | `Mastering Proactive Policing For Patrol – 01-11-2027` |
| `price`        | string | `$249.00`                                              |
| `priceValue`   | number | `249`                                                  |
| `availability` | string | `Available` or `Sold out`                              |

Remaining seat counts are not exposed.

**Place**

| Field        | Type   | Example                                          | Notes                                        |
| ------------ | ------ | ------------------------------------------------ | -------------------------------------------- |
| `city`       | string | `Roanoke`                                        | In-person: the city. Other types: the title. |
| `state`      | string | `Virginia`                                       | In-person only                               |
| `venue`      | string | `Kootenai County Sheriff's Office`               |                                              |
| `address`    | string | `5500 N Government Wy., Coeur d'Alene, ID 83815` |                                              |
| `address2`   | string |                                                  | Often empty                                  |
| `postalCode` | string |                                                  | Often empty                                  |

**Content**

| Field                     | Type          | Example                                                   | Notes                                                                                                                      |
| ------------------------- | ------------- | --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `courses`                 | string[]      | `["Mastering Proactive Policing For Patrol"]`             | Course names taught. Names can differ in capitalization from the course pages.                                             |
| `summary`                 | string        |                                                           | Plain-text excerpt                                                                                                         |
| `description`             | string (HTML) |                                                           | Cleaned HTML                                                                                                               |
| `image`                   | string        |                                                           | Featured image URL                                                                                                         |
| `imageAlt`                | string        |                                                           | Image alt text, often empty                                                                                                |
| `trainingAnnouncementUrl` | string        | `https://portal.bluetogold.com/wp-content/uploads/...pdf` | Training flyer PDF, if there is one                                                                                        |
| `instructor`              | object        |                                                           | `name`, `role`, `excerpt`, `image`, `path` (instructor page path, in the form `/instructors/{slug}`). Fields can be empty. |
| `seoTitle`                | string        |                                                           | Page title for search engines                                                                                              |
| `seoDescription`          | string        |                                                           | Page description for search engines                                                                                        |

**Free webinars only** (empty or `false` for other types)

| Field                | Type          | Notes                                 |
| -------------------- | ------------- | ------------------------------------- |
| `webinarDescription` | string (HTML) | Webinar description                   |
| `webinarCourses`     | string[]      | Related courses                       |
| `webinarVideoEmbed`  | string        | Recording embed URL, when available   |
| `certificateImage`   | string        | Certificate image URL                 |
| `isRaffle`           | boolean       | Whether the webinar includes a raffle |

## 3. Training groups

```
GET /btg-headless/v1/training-groups?limit=3
```

`limit` is 1 to 12 and defaults to 3. It returns that many upcoming trainings of each type:

```json
{ "in_person": [ ... ], "live_online": [ ... ], "free_webinar": [ ... ] }
```

Each item has the same fields as a calendar item.

## 4. In-person events list

```
GET /btg-headless/v1/events?limit=6
```

`limit` is 1 to 24 and defaults to 3. It returns upcoming in-person trainings only, with fewer fields: `id`, `start`, `end`, `city`, `state`, `venue`, `address`, `description`, `price`, `availability`, `url`, `image`, `instructor`. There is no `slug`, so the calendar is usually the better choice.

## Errors

| Situation                                          | Response                                                                           |
| -------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Unknown training slug                              | `404` `{"message":"Training event not found."}`                                    |
| Invalid parameter, such as `limit=99` on `/events` | `400` `{"code":"rest_invalid_param","message":"Invalid parameter(s): limit", ...}` |
| WordPress down or slow                             | Network error or `5xx`. Keep the existing synced data and try again later.         |

## Things to know

- **Links:** to open a training on bluetogold.com, use `https://bluetogold.com` + `path`. That page shows the date, place and price, and has a Register Now button that goes to WordPress for booking. `url` and `registrationUrl` point to `portal.bluetogold.com`.
- **Titles:** the calendar has no `title` field. Use `city` for in-person trainings, and the detail endpoint's `title` when you need the full name.
- **Closed vs sold out:** the calendar only flags closed trainings. Sold-out status, prices and tickets are only in the detail endpoint.
- **Time zone:** dates and times are in Pacific time unless the value includes a UTC offset (`countdownAt`, `startAt`, `endAt`).
- **HTML:** `description` and `webinarDescription` contain HTML. The other text fields are plain text with HTML entities already decoded.
- **Course names:** the course names in `courses` and `filters.courses` don't always match the course pages exactly (for example, "For Patrol" vs "for Patrol"). Match courses by the `filters.courses` value, not by name.
- **Load:** a full sync is about 7 calendar pages plus one detail call per training (about 160 today). Limit concurrency and add a short delay between calls.
