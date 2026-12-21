import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgSequence,
  pgTable,
  text,
  time,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

// Column names are given explicitly (snake_case in SQL, camelCase in TS).
// See docs/data-model.md for what each column means; keep the two in step.

export const trainingKind = pgEnum('training_kind', [
  'in-person',
  'live-online',
  'free-webinar',
]);

export const trainingStatus = pgEnum('training_status', [
  'open',
  'closed',
  'sold-out',
  'past',
]);

export const archiveReason = pgEnum('archive_reason', [
  'past',
  'removed',
  'hidden',
]);

export const syncRunStatus = pgEnum('sync_run_status', [
  'running',
  'success',
  'partial',
  'failed',
]);

export interface TrainingTicket {
  wpId: number;
  name: string;
  /** Display text, e.g. "$249.00". */
  price: string;
  priceCents: number;
  soldOut: boolean;
}

export interface TrainingInstructor {
  name: string | null;
  role: string | null;
  excerpt: string | null;
  imageUrl: string | null;
  /** Public site path, `/instructors/{slug}`. */
  path: string | null;
}

/** A course a training teaches. */
export interface TrainingCourse {
  /** The calendar's canonical course name when matched, else WordPress's name. */
  name: string;
  /** Course slug from the calendar filters; null when the name has no match. */
  slug: string | null;
}

/** Free-webinar-only details; `null` for other kinds. */
export interface TrainingWebinar {
  descriptionHtml: string | null;
  courses: string[];
  videoEmbedUrl: string | null;
  certificateImageUrl: string | null;
  isRaffle: boolean;
}

export interface SyncRunError {
  /** `calendar` or the training's wpId/slug. */
  target: string;
  message: string;
}

const timestamps = {
  createdAt: timestamp('created_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

// withRLS: Supabase exposes the public schema through its Data API (anon key).
// RLS with no policies blocks that; the app connects as the table owner and
// is not affected.
export const trainings = pgTable.withRLS(
  'trainings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** WordPress post id: the sync key. Slugs change, this doesn't. */
    wpId: integer('wp_id').notNull().unique(),
    slug: text('slug').notNull(),
    previousSlugs: text('previous_slugs')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),

    kind: trainingKind('kind').notNull(),
    /** WP title with "(CLOSED Training)" stripped. */
    title: text('title').notNull(),
    status: trainingStatus('status').notNull(),
    statusText: text('status_text'),
    registrationOpen: boolean('registration_open').notNull().default(false),
    /** "Register Now" target, as-is from WP. Never constructed. */
    registrationUrl: text('registration_url'),
    publicPath: text('public_path').notNull(),

    // Pacific wall-clock values, exactly as WP gives them.
    startDate: date('start_date', { mode: 'string' }).notNull(),
    endDate: date('end_date', { mode: 'string' }).notNull(),
    startTime: time('start_time'),
    endTime: time('end_time'),
    timezone: text('timezone').notNull().default('America/Los_Angeles'),
    // Real instants, for sorting and filtering.
    startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
    endsAt: timestamp('ends_at', { withTimezone: true }).notNull(),
    multiDay: boolean('multi_day').notNull().default(false),

    // In-person only; null for other kinds.
    city: text('city'),
    state: text('state'),
    stateCode: text('state_code'),
    venue: text('venue'),
    address: text('address'),
    address2: text('address2'),
    postalCode: text('postal_code'),

    displayPrice: text('display_price'),
    tickets: jsonb('tickets')
      .$type<TrainingTicket[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),

    /** Matched slugs of `courses`, for the indexed course filter. */
    courseSlugs: text('course_slugs')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    /** Every course, matched or not, in WordPress's order. */
    courses: jsonb('courses')
      .$type<TrainingCourse[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),

    summary: text('summary'),
    descriptionHtml: text('description_html'),
    imageUrl: text('image_url'),
    imageAlt: text('image_alt'),
    announcementUrl: text('announcement_url'),
    instructor: jsonb('instructor').$type<TrainingInstructor>(),
    webinar: jsonb('webinar').$type<TrainingWebinar>(),

    // Sync bookkeeping.
    wpModifiedAt: timestamp('wp_modified_at', { withTimezone: true }),
    /** sha256 of the normalized record; skip writes when unchanged. */
    contentHash: text('content_hash').notNull(),
    /** Last sync whose calendar listed this training. */
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull(),
    /** Last time the row's content changed. */
    syncedAt: timestamp('synced_at', { withTimezone: true }).notNull(),
    /** null = active. Never hard-delete. */
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    archiveReason: archiveReason('archive_reason'),

    ...timestamps,
  },
  (t) => [
    // WP keeps slugs unique among live posts, but an archived training may
    // hold a slug WP later reuses, so uniqueness covers active rows only.
    uniqueIndex('trainings_active_slug_uq')
      .on(t.slug)
      .where(sql`${t.archivedAt} is null`),
    index('trainings_archived_starts_idx').on(t.archivedAt, t.startsAt),
    index('trainings_kind_idx').on(t.kind),
    index('trainings_state_code_idx').on(t.stateCode),
    index('trainings_course_slugs_gin').using('gin', t.courseSlugs),
    index('trainings_previous_slugs_gin').using('gin', t.previousSlugs),
  ],
);

export const syncRuns = pgTable.withRLS(
  'sync_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    startedAt: timestamp('started_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    status: syncRunStatus('status').notNull().default('running'),
    /** Every calendar page returned 200. Archiving only runs when true. */
    calendarComplete: boolean('calendar_complete').notNull().default(false),
    listed: integer('listed').notNull().default(0),
    fetched: integer('fetched').notNull().default(0),
    updated: integer('updated').notNull().default(0),
    unchanged: integer('unchanged').notNull().default(0),
    archived: integer('archived').notNull().default(0),
    restored: integer('restored').notNull().default(0),
    failed: integer('failed').notNull().default(0),
    errors: jsonb('errors')
      .$type<SyncRunError[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
  },
  (t) => [index('sync_runs_started_idx').on(t.startedAt)],
);

/**
 * Fencing tokens for `distributed_locks`: grows on every acquisition, never
 * resets (the LockStore contract of @nestjs/locks).
 */
export const lockFencingSeq = pgSequence('lock_fencing_seq');

/**
 * Leases for @nestjs/locks (see src/database/postgres-lock.store.ts).
 * Lease rows rather than advisory locks: Supabase's transaction pooler
 * doesn't keep a session on one connection, so session locks don't hold.
 */
export const distributedLocks = pgTable.withRLS('distributed_locks', {
  key: text('key').primaryKey(),
  owner: text('owner').notNull(),
  fencingToken: bigint('fencing_token', { mode: 'number' }).notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
});

export type Training = typeof trainings.$inferSelect;
export type NewTraining = typeof trainings.$inferInsert;
export type SyncRun = typeof syncRuns.$inferSelect;
export type NewSyncRun = typeof syncRuns.$inferInsert;
