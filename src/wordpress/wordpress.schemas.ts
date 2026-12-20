import { z } from 'zod';

// Raw response shapes of the WordPress btg-headless API (plugin 1.18.0).
// Field reference: docs/work/training-api.md. These describe WP as it is:
// no normalization here (that lives in src/sync/).
//
// Fields the sync depends on are required: a payload without them fails
// validation and the training is skipped. Other fields may be missing or null
// (WP sends `"instructor": null` on some trainings, despite the doc) and
// become "" / [] / false, so one odd field can't drop a training. Unknown
// fields are stripped.

/** A missing or null value becomes `fallback`. */
const orDefault = <T extends z.ZodType>(schema: T, fallback: z.output<T>) =>
  schema.nullish().transform((value) => value ?? fallback);

const str = orDefault(z.string(), '');
const strList = orDefault(z.array(z.string()), []);
const bool = orDefault(z.boolean(), false);

export const wpTrainingKind = z.enum([
  'in-person',
  'live-online',
  'free-webinar',
]);
export type WpTrainingKind = z.infer<typeof wpTrainingKind>;

export const wpTrainingStatus = z.enum(['open', 'closed', 'sold-out', 'past']);
export type WpTrainingStatus = z.infer<typeof wpTrainingStatus>;

/** `YYYY-MM-DD` */
const wpDate = z.iso.date();

// ── GET /btg-headless/v1/training-calendar ───────────────────────────────

export const wpCalendarItem = z.object({
  id: z.number().int().positive(),
  slug: z.string().min(1),
  path: z.string().min(1),
  kind: wpTrainingKind,
  start: wpDate,
  end: wpDate,
  /** In-person: city. Free webinar: the webinar's title. */
  city: str,
  state: str,
  /** Free webinar: date/time text, not a venue. */
  venue: str,
  address: str,
  /** Only filled for free webinars ("Free"). */
  price: str,
  /** "Closed" or "". Doesn't show sold-out. */
  availability: str,
  url: str,
  image: str,
  instructor: str,
  time: str,
  description: str,
  summary: str,
  countdownAt: str,
});
export type WpCalendarItem = z.infer<typeof wpCalendarItem>;

const labelValue = z.object({ label: z.string(), value: z.string() });

export const wpCalendarResponse = z.object({
  items: z.array(wpCalendarItem),
  pagination: z.object({
    page: z.number().int(),
    per_page: z.number().int(),
    total: z.number().int().nonnegative(),
    total_pages: z.number().int().nonnegative(),
  }),
  filters: z.object({
    /** Full state name → two-letter code. */
    states: orDefault(z.array(labelValue), []),
    /** Course name → course slug. Match names case-insensitively. */
    courses: orDefault(z.array(labelValue), []),
    event_types: strList,
  }),
});
export type WpCalendarResponse = z.infer<typeof wpCalendarResponse>;

// ── GET /btg-headless/v1/events/{slug} ───────────────────────────────────

export const wpTicket = z.object({
  id: z.number().int(),
  name: str,
  price: str,
  priceValue: z.number().nonnegative(),
  /** "Available" or "Sold out". */
  availability: str,
});
export type WpTicket = z.infer<typeof wpTicket>;

export const wpInstructor = z.object({
  name: str,
  role: str,
  excerpt: str,
  image: str,
  /** `/instructors/{slug}` */
  path: str,
});

export const wpEventDetail = z.object({
  id: z.number().int().positive(),
  slug: z.string().min(1),
  path: z.string().min(1),
  /** May end in "(CLOSED Training)". */
  title: z.string().min(1),
  kind: wpTrainingKind,
  /** ISO timestamp with offset. */
  modified: z.string().min(1),

  start: wpDate,
  end: wpDate,
  /** `HH:MM:SS` in `timezone`, or "". */
  startTime: str,
  endTime: str,
  timezone: orDefault(z.string(), 'America/Los_Angeles'),
  multiDay: bool,
  /** Free webinars only: ISO with offset. "" otherwise. */
  startAt: str,
  endAt: str,

  status: wpTrainingStatus,
  availability: str,
  registrationOpen: bool,
  registrationUrl: str,
  displayPrice: str,
  tickets: orDefault(z.array(wpTicket), []),

  city: str,
  state: str,
  venue: str,
  address: str,
  address2: str,
  postalCode: str,

  courses: strList,
  summary: str,
  description: str,
  image: str,
  imageAlt: str,
  trainingAnnouncementUrl: str,
  instructor: orDefault(wpInstructor, {
    name: '',
    role: '',
    excerpt: '',
    image: '',
    path: '',
  }),

  webinarDescription: str,
  webinarCourses: strList,
  webinarVideoEmbed: str,
  certificateImage: str,
  isRaffle: bool,
});
export type WpEventDetail = z.infer<typeof wpEventDetail>;

/** Body of a 404 from `events/{slug}`. */
export const wpNotFound = z.object({ message: z.string() });
