import { PGlite } from '@electric-sql/pglite';
import { eq, sql } from 'drizzle-orm';
import { drizzle, type PgliteDatabase } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { join } from 'node:path';
import { type NewTraining, trainings } from './schema.js';

// Applies the real migrations to an in-process Postgres (PGlite), so the
// generated SQL is checked, not just the TypeScript schema.

const training = (overrides: Partial<NewTraining> = {}): NewTraining => ({
  wpId: 211129,
  slug: 'roanoke-virginia-01112027',
  kind: 'in-person',
  title: 'Roanoke, Virginia',
  status: 'open',
  publicPath: '/training/roanoke-virginia-01112027',
  startDate: '2027-01-11',
  endDate: '2027-01-11',
  startTime: '08:00:00',
  endTime: '17:00:00',
  startsAt: new Date('2027-01-11T16:00:00Z'),
  endsAt: new Date('2027-01-12T01:00:00Z'),
  tickets: [
    {
      wpId: 191817,
      name: 'Ticket',
      price: '$249.00',
      priceCents: 24900,
      soldOut: false,
    },
  ],
  contentHash: 'hash',
  lastSeenAt: new Date(),
  syncedAt: new Date(),
  ...overrides,
});

/** Drizzle wraps the driver's error: walk the causes. */
const pgCode = (error: unknown): string | undefined => {
  for (
    let e = error as { code?: string; cause?: unknown } | undefined;
    e;
    e = e.cause as typeof e
  ) {
    if (e.code) return e.code;
  }
  return undefined;
};

describe('database schema (migrations on PGlite)', () => {
  let client: PGlite;
  let db: PgliteDatabase;

  beforeAll(async () => {
    client = new PGlite();
    db = drizzle({ client });
    await migrate(db, {
      migrationsFolder: join(import.meta.dirname, '..', '..', 'drizzle'),
    });
  });

  afterAll(() => client.close());

  beforeEach(() => db.delete(trainings));

  it('round-trips a training, with defaults, arrays and jsonb', async () => {
    await db.insert(trainings).values(training());

    const [row] = await db.select().from(trainings);

    expect(row.timezone).toBe('America/Los_Angeles');
    expect(row.previousSlugs).toEqual([]);
    expect(row.courseSlugs).toEqual([]);
    expect(row.tickets[0].priceCents).toBe(24900);
    expect(row.startDate).toBe('2027-01-11');
    expect(row.startsAt.toISOString()).toBe('2027-01-11T16:00:00.000Z');
    expect(row.archivedAt).toBeNull();
  });

  it('upserts on wp_id', async () => {
    await db.insert(trainings).values(training());
    await db
      .insert(trainings)
      .values(training({ slug: 'renamed', status: 'sold-out' }))
      .onConflictDoUpdate({
        target: trainings.wpId,
        set: { slug: sql`excluded.slug`, status: sql`excluded.status` },
      });

    const rows = await db.select().from(trainings);

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ slug: 'renamed', status: 'sold-out' });
  });

  it('keeps slugs unique among active trainings only', async () => {
    await db.insert(trainings).values(training());

    const duplicate = await db
      .insert(trainings)
      .values(training({ wpId: 999 }))
      .catch((e: unknown) => e);
    expect(pgCode(duplicate)).toBe('23505');

    await db
      .update(trainings)
      .set({ archivedAt: new Date(), archiveReason: 'removed' })
      .where(eq(trainings.wpId, 211129));
    await expect(
      db.insert(trainings).values(training({ wpId: 999 })),
    ).resolves.toBeDefined();
  });

  it('rejects values outside the enums', async () => {
    const error = await db
      .insert(trainings)
      .values(training({ kind: 'hybrid' as never }))
      .catch((e: unknown) => e);

    expect(pgCode(error)).toBe('22P02');
  });

  it('enables row-level security (blocks the Supabase Data API)', async () => {
    const { rows } = await client.query<{
      relname: string;
      relrowsecurity: boolean;
    }>(
      `select relname, relrowsecurity from pg_class where relname in ('trainings', 'sync_runs') order by relname`,
    );

    expect(rows).toEqual([
      { relname: 'sync_runs', relrowsecurity: true },
      { relname: 'trainings', relrowsecurity: true },
    ]);
  });
});
