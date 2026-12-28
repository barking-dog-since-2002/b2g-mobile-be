import { z } from 'zod';

// Request schemas and response types of the mobile /v1 trainings API.
// The response shapes are a contract with the app: docs/data-model.md.

export const trainingKinds = [
  'in-person',
  'live-online',
  'free-webinar',
] as const;
export type TrainingKind = (typeof trainingKinds)[number];

/** WordPress slugs: lowercase letters, digits and hyphens. */
export const slugSchema = z.string().regex(/^[a-z0-9-]{1,200}$/);

/** Most words a search may have; each must match. */
export const MAX_SEARCH_WORDS = 8;

export const listTrainingsQuery = z
  .object({
    q: z
      .string()
      .trim()
      .max(100)
      // Lowercase, single spaces, straight apostrophes: one cache key per search.
      .transform((s) =>
        s
          .replace(/[\u2018\u2019]/g, "'")
          .replace(/\s+/g, ' ')
          .toLowerCase(),
      )
      .refine((s) => s.split(' ').length <= MAX_SEARCH_WORDS, {
        message: `at most ${MAX_SEARCH_WORDS} words`,
      })
      .transform((s) => s || undefined)
      .optional()
      .describe(
        'Search title, city, state, venue, instructor, courses and summary. ' +
          'Every word must match (any order, any case).',
      ),
    kind: z.enum(trainingKinds).optional().describe('Training kind'),
    state: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{2}$/, 'must be a two-letter state code')
      .optional()
      .describe('Two-letter state code, any case, e.g. `VA` (in-person only)'),
    course: z
      .string()
      .trim()
      .toLowerCase()
      .pipe(slugSchema)
      .optional()
      .describe('Course slug, from `/v1/trainings/filters`'),
    from: z.iso
      .date()
      .optional()
      .describe('Starts on or after, `YYYY-MM-DD` (Pacific)'),
    to: z.iso
      .date()
      .optional()
      .describe('Starts on or before, `YYYY-MM-DD` (Pacific)'),
    page: z.coerce
      .number()
      .int()
      .min(1)
      .max(1000)
      .default(1)
      .describe('Page number'),
    perPage: z.coerce
      .number()
      .int()
      .min(1)
      .max(50)
      .default(20)
      .describe('Items per page'),
  })
  .refine((q) => !q.from || !q.to || q.from <= q.to, {
    message: 'from must be on or before to',
    path: ['from'],
  });
export type ListTrainingsQuery = z.output<typeof listTrainingsQuery>;

export const groupsQuery = z.object({
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(12)
    .default(3)
    .describe('Trainings per kind'),
});
export type GroupsQuery = z.output<typeof groupsQuery>;

// ── Responses ────────────────────────────────────────────────────────────
// Zod schemas only to document the contract (OpenAPI) and derive the types;
// responses are built by trainings.mapper.ts, not parsed at runtime.

const nullableString = z.string().nullable();

export const trainingStatuses = ['open', 'closed', 'sold-out', 'past'] as const;

const locationSummary = z.object({
  city: nullableString,
  state: nullableString,
  stateCode: nullableString.meta({ example: 'VA' }),
});
export type TrainingLocationSummary = z.infer<typeof locationSummary>;

export const trainingListItemSchema = z.object({
  slug: z.string().meta({ example: 'roanoke-virginia-01112027' }),
  kind: z.enum(trainingKinds),
  title: z.string(),
  status: z.enum(trainingStatuses),
  statusText: nullableString,
  startDate: z.iso.date().describe('Pacific date'),
  endDate: z.iso.date().describe('Pacific date'),
  timeText: nullableString.describe(
    'e.g. `8:00 AM – 5:00 PM local time` (in person) or `10:00 AM PT` ' +
      '(online); null when WordPress gives no time',
  ),
  startsAt: z.iso
    .datetime({ offset: true })
    .describe(
      'ISO 8601 with the Pacific offset. An exact moment for online classes ' +
        'only: in-person hours are local to the city, so do not convert them',
    ),
  location: locationSummary.nullable().describe('In-person only'),
  displayPrice: nullableString,
  imageUrl: nullableString,
  instructorName: nullableString,
  courseNames: z.array(z.string()),
});
export type TrainingListItem = z.infer<typeof trainingListItemSchema>;

export const trainingListSchema = z.object({
  items: z.array(trainingListItemSchema),
  pagination: z.object({
    page: z.number().int(),
    perPage: z.number().int(),
    total: z.number().int(),
    totalPages: z.number().int(),
  }),
});
export type TrainingList = z.infer<typeof trainingListSchema>;

const option = z.object({ label: z.string(), value: z.string() });
export const trainingFiltersSchema = z.object({
  kinds: z.array(z.enum(trainingKinds)),
  states: z.array(option).describe('`value` is the state code'),
  courses: z.array(option).describe('`value` is the course slug'),
});
export type TrainingFilters = z.infer<typeof trainingFiltersSchema>;

export const trainingGroupsSchema = z.object({
  inPerson: z.array(trainingListItemSchema),
  liveOnline: z.array(trainingListItemSchema),
  freeWebinar: z.array(trainingListItemSchema),
});
export type TrainingGroups = z.infer<typeof trainingGroupsSchema>;

export const trainingDetailSchema = z.object({
  slug: z.string().meta({ example: 'roanoke-virginia-01112027' }),
  kind: z.enum(trainingKinds),
  title: z.string(),
  status: z.enum(trainingStatuses),
  statusText: nullableString,
  startDate: z.iso.date(),
  endDate: z.iso.date(),
  timeText: nullableString,
  startsAt: z.iso.datetime({ offset: true }),
  endsAt: z.iso.datetime({ offset: true }),
  multiDay: z.boolean(),
  location: locationSummary
    .extend({
      venue: nullableString,
      address: nullableString,
      address2: nullableString,
      postalCode: nullableString,
    })
    .nullable(),
  registration: z
    .object({ open: z.boolean(), url: nullableString })
    .describe(
      '"Register Now": open the URL as-is; hide the button when `open` is false',
    ),
  displayPrice: nullableString,
  tickets: z.array(
    z.object({ name: z.string(), price: z.string(), soldOut: z.boolean() }),
  ),
  summary: nullableString,
  descriptionHtml: nullableString,
  imageUrl: nullableString,
  imageAlt: nullableString,
  announcementUrl: nullableString,
  instructor: z
    .object({
      name: nullableString,
      role: nullableString,
      excerpt: nullableString,
      imageUrl: nullableString,
    })
    .nullable(),
  courses: z.array(z.object({ slug: nullableString, name: z.string() })),
  webinar: z
    .object({
      descriptionHtml: nullableString,
      videoEmbedUrl: nullableString,
      certificateImageUrl: nullableString,
      isRaffle: z.boolean(),
    })
    .nullable(),
  shareUrl: z.string().describe('The bluetogold.com page, for sharing'),
});
export type TrainingDetail = z.infer<typeof trainingDetailSchema>;

/** Nest's error body (400 and 404). */
export const errorSchema = z.object({
  statusCode: z.number().int(),
  message: z.union([z.string(), z.array(z.string())]),
  error: z.string(),
});
