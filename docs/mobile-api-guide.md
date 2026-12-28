# Blue to Gold mobile API: how to use it

This API gives the mobile app the Blue to Gold trainings: in-person classes, live online classes and
free webinars. It is read-only. Trainings need no sign-in; `/v1/me` does. Every response is JSON.

The data comes from the bluetogold.com website and is refreshed every 10 minutes. A change on the
website (a new training, a sold-out class) reaches the API within about 20 minutes.

## Base URL

| Environment | Base URL |
|---|---|
| Local (developer's computer) | `http://localhost:8000` |
| Android emulator → developer's computer | `http://10.0.2.2:8000` |
| Production | `https://mobile-api.bluetogold.com` |

Every path starts with the version: `/v1/...`.

**Web build of the app:** a browser only lets the app read responses if the app's address (e.g.
`http://localhost:8081` for Expo web) is in the API's `CORS_ORIGINS` setting. Ask the backend team to add
new addresses. The iOS and Android apps don't need this.

**Interactive docs:** open `{base URL}/docs` in a browser (Swagger UI). It lists every endpoint,
parameter and field, and **Try it out** sends real requests. The OpenAPI file at `{base URL}/docs-json`
can generate client code.

## Which endpoint for which screen

| Screen | Call |
|---|---|
| Home: a few upcoming trainings of each kind | `GET /v1/trainings/groups` |
| Trainings list, with search and filters | `GET /v1/trainings` |
| Filter menus (kinds, states, courses) | `GET /v1/trainings/filters` |
| Training details, Register Now, Share | `GET /v1/trainings/{slug}` |

---

## `GET /v1/trainings`: list and search

Returns upcoming trainings, soonest first. A training drops off the list once it has ended.

### Query parameters

All are optional, and they can be combined.

| Parameter | Example | Meaning |
|---|---|---|
| `q` | `q=search seizure` | Search. Every word must appear in the title, city, state, venue, instructor, course names or summary. Any case, any order. Up to 100 characters and 8 words. |
| `kind` | `kind=in-person` | `in-person`, `live-online` or `free-webinar` |
| `state` | `state=VA` | Two-letter state code, any case. In-person trainings only. |
| `course` | `course=mastering-search-seizure` | A course `value` from `/v1/trainings/filters` |
| `from` | `from=2027-01-01` | Starts on or after this date (`YYYY-MM-DD`, Pacific time) |
| `to` | `to=2027-01-31` | Starts on or before this date. Must not be before `from`. |
| `page` | `page=2` | Page number, from 1. Default 1. |
| `perPage` | `perPage=20` | Items per page, 1–50. Default 20. |

Search matches parts of words. `meyer` finds "Sean Meyer" and "Craig Meyer", and a short word like `va`
also matches "Nevada". To filter by state, use `state=VA`. URL-encode the search text: the space in
`search seizure` becomes `%20`.

### Example

```
GET /v1/trainings?kind=in-person&state=VA&page=1&perPage=20
```

```json
{
  "items": [
    {
      "slug": "roanoke-virginia-01112027",
      "kind": "in-person",
      "title": "Roanoke, Virginia",
      "status": "open",
      "statusText": null,
      "startDate": "2027-01-11",
      "endDate": "2027-01-11",
      "timeText": "8:00 AM – 6:00 PM local time",
      "startsAt": "2027-01-11T08:00:00-08:00",
      "location": { "city": "Roanoke", "state": "Virginia", "stateCode": "VA" },
      "displayPrice": "$249.00",
      "imageUrl": "https://bluetogold.com/wp-content/uploads/2026/03/Virginia-SM.jpg",
      "instructorName": "Sean Meyer",
      "courseNames": ["Mastering Proactive Policing For Patrol"]
    }
  ],
  "pagination": { "page": 1, "perPage": 20, "total": 1, "totalPages": 1 }
}
```

**Paging:** request `page + 1` while `page < totalPages`. A page past the end returns an empty
`items` list. Because trainings come and go, a long scroll can occasionally skip or repeat one item.
Pull-to-refresh from page 1 resets the list.

---

## `GET /v1/trainings/filters`: options for the filter menus

Returns only the options that have at least one upcoming training, so a filter never leads to an empty
list.

```json
{
  "kinds": ["in-person", "live-online", "free-webinar"],
  "states": [
    { "label": "Alabama", "value": "AL" },
    { "label": "Arizona", "value": "AZ" }
  ],
  "courses": [
    { "label": "Advanced Criminal Investigations", "value": "advanced-criminal-investigations" }
  ]
}
```

Show `label` to the user, and send `value` as `state=` or `course=` to `/v1/trainings`. The options
rarely change: load them once when the list screen opens.

---

## `GET /v1/trainings/groups`: home screen

The next few trainings of each kind.

| Parameter | Meaning |
|---|---|
| `limit` | Trainings per kind, 1–12. Default 3. |

```json
{
  "inPerson":    [ /* list items, same shape as in /v1/trainings */ ],
  "liveOnline":  [ ],
  "freeWebinar": [ ]
}
```

A group can be empty. Hide that section when it is.

---

## `GET /v1/trainings/{slug}`: training details

`slug` comes from a list item. Example: `GET /v1/trainings/roanoke-virginia-01112027`.

```json
{
  "slug": "roanoke-virginia-01112027",
  "kind": "in-person",
  "title": "Roanoke, Virginia",
  "status": "open",
  "statusText": null,
  "startDate": "2027-01-11",
  "endDate": "2027-01-11",
  "timeText": "8:00 AM – 6:00 PM local time",
  "startsAt": "2027-01-11T08:00:00-08:00",
  "endsAt": "2027-01-11T18:00:00-08:00",
  "multiDay": false,
  "location": {
    "city": "Roanoke",
    "state": "Virginia",
    "stateCode": "VA",
    "venue": "Roanoke Police Academy",
    "address": "5401-B Barns Ave NW, Roanoke, VA 24019",
    "address2": null,
    "postalCode": null
  },
  "registration": {
    "open": true,
    "url": "https://portal.bluetogold.com/product/roanoke-virginia-01112027/"
  },
  "displayPrice": "$249.00",
  "tickets": [
    { "name": "Mastering Proactive Policing For Patrol – 01-11-2027", "price": "$249.00", "soldOut": false }
  ],
  "summary": "Mastering Proactive Policing For Patrol Monday, January 11, 2027 | 8:00 AM – 6:00 PM",
  "descriptionHtml": "<p><strong>Mastering Proactive Policing For Patrol</strong><br>\nMonday, January 11, 2027 | 8:00 AM – 6:00 PM</p>",
  "imageUrl": "https://bluetogold.com/wp-content/uploads/2026/03/Virginia-SM.jpg",
  "imageAlt": null,
  "announcementUrl": "https://bluetogold.com/wp-content/uploads/2026/12/Roanoke-Virginia.pdf",
  "instructor": {
    "name": "Sean Meyer",
    "role": "Proactive Policing Instructor",
    "excerpt": "Sean Meyer has served as a law enforcement officer in the State of New Jersey since 2015…",
    "imageUrl": "https://bluetogold.com/wp-content/uploads/2023/10/Sean-Meyer-768x789.jpg"
  },
  "courses": [
    { "slug": "mastering-proactive-policing-for-patrol", "name": "Mastering Proactive Policing For Patrol" }
  ],
  "webinar": null,
  "shareUrl": "https://bluetogold.com/training/roanoke-virginia-01112027"
}
```

For a free webinar, `location` is `null` and `webinar` is filled in:

```json
"webinar": {
  "descriptionHtml": "<p>…</p>",
  "videoEmbedUrl": "https://…",
  "certificateImageUrl": "https://…",
  "isRaffle": false
}
```

**Renamed trainings:** the website sometimes renames a training, for example when registration
closes. The old slug still works and returns the training under its new `slug`. When the response's
`slug` differs from the one you asked for, store the new one.

**Not found:** an unknown, removed or ended training returns `404`. Show "This training is no longer
available" and go back to the list.

---

## `GET /v1/me`: who is signed in

Needs sign-in: send the Clerk session token as `Authorization: Bearer <token>`. Get it from Clerk's
`getToken()` just before each request, because it lasts about a minute. Never log or store it.

```json
{ "id": "user_2abc", "email": "officer@example.test", "role": "student" }
```

`role` is `student` or `staff`. Don't cache the answer.

| Status | Meaning | What the app does |
|---|---|---|
| 401 | Not signed in, token expired, or account deleted | Get a new token once; then ask to sign in |
| 403 | The email address isn't verified | Ask the user to verify it |
| 503 | Sign-in can't be checked right now | Offer to retry; don't sign the user out |

---

## Fields and how to show them

### Kinds

| `kind` | What it is | `location` | `webinar` |
|---|---|---|---|
| `in-person` | A class at a venue | filled in | `null` |
| `live-online` | A paid class over Zoom | `null` | `null` |
| `free-webinar` | A free online session | `null` | filled in |

### Status

| `status` | Meaning | Suggested display |
|---|---|---|
| `open` | Registration is open | "Register Now" button |
| `sold-out` | Every ticket is sold | "Sold out" badge, no button |
| `closed` | Registration is closed | "Registration closed" badge, no button |
| `past` | Already took place (rare in lists) | "Ended" |

`statusText` holds the website's own wording when it has one (e.g. "Registration closed"). If it isn't
`null`, prefer it for the badge.

### Register Now

- Show the button only when `registration.open` is `true`.
- Open `registration.url` exactly as given, in the browser or an in-app browser. For paid classes it is
  the checkout page on portal.bluetogold.com; for webinars, the sign-up page.
- Don't build or change this URL in the app.

### Share

Share `shareUrl`, the training's page on bluetogold.com.

### Dates and times

**In-person** hours are **local to the city** where the class is held. **Live online** classes and **free
webinars** are in **Pacific time**, as on the website.

- **To display a time,** use `timeText` (e.g. `8:00 AM – 6:00 PM local time` or `10:00 AM PT`) as-is. It is `null` when the
  website gives no time; show only the date then.
- **To display a date,** use `startDate` and `endDate` (`YYYY-MM-DD`, Pacific). Format them in the app,
  but don't convert them to the phone's time zone, or a training can appear a day early or late.
  `multiDay` is `true` when the dates differ, e.g. "Dec 16 – Dec 23".
- **For "Add to calendar" or countdowns,** use `startsAt` / `endsAt` for online classes only. There they are
  exact moments (ISO 8601 with the Pacific offset), safe to convert to the phone's time zone. For in-person
  classes they are **not** exact moments: use them for sorting, and never convert them.

### Everything else

- **Prices** (`displayPrice`, `tickets[].price`) are text, ready to show (`"$249.00"`, `"Free"`).
  `displayPrice` can be `null`; show nothing then.
- **HTML fields** (`descriptionHtml`, `webinar.descriptionHtml`) are HTML from the website. Render them
  with an HTML view. `summary` is the same content as plain text, for previews.
- **Images:** `imageUrl` and `instructor.imageUrl` can be `null`. Have a placeholder.
- **`announcementUrl`:** a PDF flyer, when there is one.
- **Nullable fields:** any field shown as `null` in the examples can be `null`. Handle it.

---

## Errors

Every error has the same JSON shape.

| Status | When | Body |
|---|---|---|
| `400` | A parameter is invalid | `message` is a list, one entry per problem |
| `404` | No such training | `message` is `"Training not found"` |
| `500` / `503` | Server problem | Retry later; keep showing what you have |

```json
{
  "statusCode": 400,
  "error": "Bad Request",
  "message": [
    "kind: Invalid option: expected one of \"in-person\"|\"live-online\"|\"free-webinar\"",
    "perPage: Too big: expected number to be <=50"
  ]
}
```

The `400` messages are for developers, not for users. A `400` means the app sent something wrong.

---

## Caching and refreshing

- Responses carry `Cache-Control: public, max-age=60` (5 minutes for `/filters`). An HTTP client that
  respects it can reuse a response for that long without calling the API.
- Responses carry an `ETag`. Send it back as `If-None-Match`; if nothing changed, the API answers
  `304 Not Modified` with no body, and the copy you have is still current.
- The data changes at most every 10 minutes. Load a screen when it opens and on pull-to-refresh.
  Don't poll in the background.

---

## Compatibility

`/v1` doesn't break. New fields and new optional parameters may be added, so:

- Ignore fields the app doesn't know.
- Treat an unknown `kind` or `status` value gracefully (e.g. hide the item or show a neutral badge)
  instead of crashing.

A change that would break the app (removing or renaming a field, changing its type) would come as
`/v2`, with `/v1` kept running during the transition.

---

## Quick test with curl

```bash
curl "http://localhost:8000/v1/trainings/groups?limit=3"
curl "http://localhost:8000/v1/trainings?q=texas&perPage=5"
curl "http://localhost:8000/v1/trainings/filters"
curl "http://localhost:8000/v1/trainings/roanoke-virginia-01112027"
```

On a developer's computer, image and registration links point at the local website copy
(`bluegold.local`), which a phone can't open. They are real website links once the API is synced from
the live site.
