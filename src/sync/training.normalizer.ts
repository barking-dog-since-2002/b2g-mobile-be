import { createHash } from 'node:crypto';
import type {
  NewTraining,
  TrainingCourse,
  TrainingInstructor,
  TrainingTicket,
  TrainingWebinar,
} from '../database/schema.js';
import type {
  WpCalendarResponse,
  WpEventDetail,
} from '../wordpress/wordpress.schemas.js';
import {
  endOfDay,
  PACIFIC,
  startOfDay,
  zonedToInstant,
} from '../common/pacific-time.js';

/**
 * What the normalizer produces: every content column of `trainings`.
 * Sync bookkeeping (hash, seen/synced times, archiving, previous slugs) is
 * added by the sync service.
 */
export type NormalizedTraining = Omit<
  NewTraining,
  | 'id'
  | 'previousSlugs'
  | 'contentHash'
  | 'lastSeenAt'
  | 'syncedAt'
  | 'archivedAt'
  | 'archiveReason'
  | 'createdAt'
  | 'updatedAt'
>;

/** Lookups built from the calendar's `filters`, shared by every training of a run. */
export interface NormalizeContext {
  /** lower-cased full state name → two-letter code */
  stateCodes: Map<string, string>;
  /** lower-cased course name → the calendar's course (slug and canonical name) */
  courses: Map<string, { slug: string; name: string }>;
}

export function buildNormalizeContext(
  filters: WpCalendarResponse['filters'],
): NormalizeContext {
  return {
    stateCodes: new Map(filters.states.map((s) => [key(s.label), s.value])),
    courses: new Map(
      filters.courses.map((c) => [
        key(c.label),
        { slug: c.value, name: c.label.trim() },
      ]),
    ),
  };
}

/** Rules: docs/wordpress-source.md → "Normalization rules". */
export function normalizeTraining(
  wp: WpEventDetail,
  context: NormalizeContext,
): NormalizedTraining {
  const timezone = wp.timezone || PACIFIC;
  const startTime = toTime(wp.startTime);
  const endTime = toTime(wp.endTime);
  const startsAt = wp.startAt
    ? new Date(wp.startAt)
    : startTime
      ? zonedToInstant(wp.start, startTime, timezone)
      : startOfDay(wp.start, timezone);
  const endsAt = wp.endAt
    ? new Date(wp.endAt)
    : endTime
      ? zonedToInstant(wp.end, endTime, timezone)
      : wp.startAt
        ? startsAt
        : endOfDay(wp.end, timezone);

  const inPerson = wp.kind === 'in-person';
  const isWebinar = wp.kind === 'free-webinar';
  const state = inPerson ? orNull(wp.state) : null;
  const courses = (wp.courses.length > 0 ? wp.courses : wp.webinarCourses)
    .map((name) => name.trim())
    .filter(Boolean)
    .map(
      (name): TrainingCourse =>
        context.courses.get(key(name)) ?? { name, slug: null },
    );

  return {
    wpId: wp.id,
    slug: wp.slug,
    kind: wp.kind,
    title: stripClosed(wp.title),
    status: wp.status,
    statusText: orNull(wp.availability),
    registrationOpen: wp.registrationOpen,
    registrationUrl: orNull(wp.registrationUrl),
    publicPath: wp.path,

    startDate: wp.start,
    endDate: wp.end,
    startTime,
    endTime,
    timezone,
    startsAt,
    endsAt,
    multiDay: wp.multiDay || wp.start !== wp.end,

    // Only in-person trainings have a place: webinars put their title in
    // `city` and date text in `venue`, live online puts "LIVE via Zoom" in `address`.
    city: inPerson ? cityName(wp.city, state) : null,
    state,
    stateCode: state ? (context.stateCodes.get(key(state)) ?? null) : null,
    venue: inPerson ? orNull(wp.venue) : null,
    address: inPerson ? orNull(wp.address) : null,
    address2: inPerson ? orNull(wp.address2) : null,
    postalCode: inPerson ? orNull(wp.postalCode) : null,

    displayPrice: orNull(wp.displayPrice),
    tickets: wp.tickets.map((t): TrainingTicket => ({
      wpId: t.id,
      name: t.name.trim(),
      price: t.price,
      priceCents: Math.round(t.priceValue * 100),
      soldOut: t.availability.toLowerCase() === 'sold out',
    })),

    courses,
    courseSlugs: [
      ...new Set(
        courses
          .map((c) => c.slug)
          .filter((slug): slug is string => slug !== null),
      ),
    ],

    summary: orNull(wp.summary),
    descriptionHtml: orNull(wp.description),
    imageUrl: orNull(wp.image),
    imageAlt: orNull(wp.imageAlt),
    announcementUrl: orNull(wp.trainingAnnouncementUrl),
    instructor: toInstructor(wp.instructor),
    webinar: isWebinar
      ? ({
          descriptionHtml: orNull(wp.webinarDescription),
          courses: wp.webinarCourses,
          videoEmbedUrl: orNull(wp.webinarVideoEmbed),
          certificateImageUrl: orNull(wp.certificateImage),
          isRaffle: wp.isRaffle,
        } satisfies TrainingWebinar)
      : null,

    wpModifiedAt: toDate(wp.modified),
  };
}

/** Course names with no calendar match (logged by the sync). */
export function unmatchedCourses(training: NormalizedTraining): string[] {
  return (training.courses ?? [])
    .filter((c) => c.slug === null)
    .map((c) => c.name);
}

/**
 * sha256 of the normalized record with keys sorted, so the same content always
 * hashes the same. `wpModifiedAt` is left out: a sell-out may not bump it, and
 * a bump without a content change needs no write.
 */
export function contentHash(training: NormalizedTraining): string {
  const { wpModifiedAt: _ignored, ...content } = training;
  return createHash('sha256').update(stableStringify(content)).digest('hex');
}

function stableStringify(value: unknown): string {
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`);
    return `{${entries.join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

function toInstructor(
  wp: WpEventDetail['instructor'],
): TrainingInstructor | null {
  const instructor: TrainingInstructor = {
    name: orNull(wp.name),
    role: orNull(wp.role),
    excerpt: orNull(wp.excerpt),
    imageUrl: orNull(wp.image),
    path: orNull(wp.path),
  };
  return Object.values(instructor).some((v) => v !== null) ? instructor : null;
}

/** `HH:MM[:SS]` → `HH:MM:SS`; anything else → null. */
function toTime(value: string): string | null {
  const match = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(value.trim());
  return match ? `${match[1]}:${match[2]}:${match[3] ?? '00'}` : null;
}

function toDate(value: string): Date | null {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Closed trainings carry "(CLOSED Training)" in the title (and sometimes the city); `status` says it already. */
function stripClosed(value: string): string {
  return value.replace(/\s*\(closed training\)\s*$/i, '').trim();
}

/**
 * The city alone. Once registration closes, WordPress replaces `city` with the
 * full title ("Coeur d’Alene, Idaho (CLOSED Training)"): drop the marker and a
 * trailing ", <state>", which `state` already holds. "Iowa City" stays as is.
 */
export function cityName(value: string, state: string | null): string | null {
  let city = stripClosed(value);
  if (state) {
    const suffix = `, ${state}`.toLowerCase();
    if (city.toLowerCase().endsWith(suffix)) {
      city = city.slice(0, -suffix.length);
    }
  }
  return orNull(city);
}

function orNull(value: string): string | null {
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

function key(label: string): string {
  return label.trim().replace(/\s+/g, ' ').toLowerCase();
}
