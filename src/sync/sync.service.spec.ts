import type { PGlite } from '@electric-sql/pglite';
import type { ConfigService } from '@nestjs/config';
import type { Locks } from '@nestjs/locks';
import { eq } from 'drizzle-orm';
import type { Env } from '../config/env.js';
import type { Database } from '../database/database.js';
import { syncRuns, trainings } from '../database/schema.js';
import { calendarFixture, eventFixture } from '../test-support/fixtures.js';
import { createTestDatabase } from '../test-support/test-database.js';
import type { WordPressClient } from '../wordpress/wordpress.client.js';
import { WordPressHttpError } from '../wordpress/wordpress.errors.js';
import type {
  WpCalendarItem,
  WpCalendarResponse,
  WpEventDetail,
} from '../wordpress/wordpress.schemas.js';
import type { ResponseCache } from '../cache/response-cache.service.js';
import { SyncRepository } from './sync.repository.js';
import { SyncService } from './sync.service.js';

/**
 * A WordPress stand-in: calendar pages and event details are plain data the
 * test edits between runs. It behaves like WP where it matters: a page past
 * the end returns the last page, an unknown slug returns null (404).
 */
class FakeWordPress {
  pages: WpCalendarItem[][] = [];
  events = new Map<string, WpEventDetail>();
  failingPages = new Set<number>();
  eventCalls: string[] = [];
  private readonly filters = calendarFixture().filters;

  /** Lists `details` in the calendar, `perPage` per page, and serves their details. */
  publish(details: WpEventDetail[], perPage = 24): void {
    const items = details.map(toCalendarItem);
    this.pages = [];
    for (let i = 0; i < items.length; i += perPage) {
      this.pages.push(items.slice(i, i + perPage));
    }
    for (const detail of details) this.events.set(detail.slug, detail);
  }

  /** Takes a training out of the calendar (its detail stays unless deleted). */
  unlist(slug: string): void {
    this.pages = this.pages.map((page) => page.filter((i) => i.slug !== slug));
  }

  async getCalendarPage(page: number): Promise<WpCalendarResponse> {
    if (this.failingPages.has(page)) {
      throw new WordPressHttpError(`calendar?page=${page}`, 503);
    }
    const last = Math.max(1, this.pages.length);
    const index = Math.min(page, last) - 1;
    const items = this.pages[index] ?? [];
    return {
      items,
      pagination: {
        page: index + 1,
        per_page: 24,
        total: this.pages.flat().length,
        total_pages: this.pages.length,
      },
      filters: this.filters,
    };
  }

  async getEvent(slug: string): Promise<WpEventDetail | null> {
    this.eventCalls.push(slug);
    return this.events.get(slug) ?? null;
  }
}

function toCalendarItem(d: WpEventDetail): WpCalendarItem {
  return {
    id: d.id,
    slug: d.slug,
    path: d.path,
    kind: d.kind,
    start: d.start,
    end: d.end,
    city: d.city,
    state: d.state,
    venue: d.venue,
    address: d.address,
    price: '',
    availability: d.status === 'closed' ? 'Closed' : '',
    url: '',
    image: d.image,
    instructor: d.instructor.name,
    time: '',
    description: d.description,
    summary: d.summary,
    countdownAt: '',
  };
}

const config = {
  get: (key: keyof Env) =>
    ({ SYNC_CONCURRENCY: 2, SYNC_REQUEST_DELAY_MS: 0 })[key as string],
} as unknown as ConfigService<Env, true>;

/** A lock that is always free (the real store is covered by its contract test). */
const freeLocks = {
  acquire: async () => ({
    signal: new AbortController().signal,
    release: async () => true,
  }),
} as unknown as Locks;

/** Records invalidations; the cache itself is covered by its own tests. */
const invalidations: number[] = [];
const cache = {
  invalidate: async () => {
    invalidations.push(Date.now());
  },
} as unknown as ResponseCache;

const all = () => [
  eventFixture('in-person-open'),
  eventFixture('in-person-closed'),
  eventFixture('live-online'),
  eventFixture('free-webinar'),
];

describe('SyncService (PGlite + fake WordPress)', () => {
  let client: PGlite;
  let db: Database;
  let wp: FakeWordPress;
  let service: SyncService;

  const run = async () => {
    const result = await service.run('manual');
    if (!result) throw new Error('lock not acquired');
    return result;
  };
  const row = async (wpId: number) =>
    (await db.select().from(trainings).where(eq(trainings.wpId, wpId)))[0];

  beforeAll(async () => {
    ({ db, client } = await createTestDatabase());
  });

  afterAll(() => client.close());

  beforeEach(async () => {
    await db.delete(trainings);
    await db.delete(syncRuns);
    wp = new FakeWordPress();
    service = new SyncService(
      wp as unknown as WordPressClient,
      new SyncRepository(db),
      freeLocks,
      cache,
      config,
    );
  });

  it('inserts every listed training and logs the run', async () => {
    wp.publish(all());

    const result = await run();

    expect(result).toMatchObject({
      status: 'success',
      calendarComplete: true,
      listed: 4,
      fetched: 4,
      updated: 4,
      unchanged: 0,
      failed: 0,
    });
    expect(await db.select().from(trainings)).toHaveLength(4);
    const [log] = await db.select().from(syncRuns);
    expect(log).toMatchObject({ status: 'success', updated: 4 });
    expect(log.finishedAt).toBeInstanceOf(Date);
  });

  it('pages through the calendar up to total_pages and dedupes', async () => {
    wp.publish(all(), 3); // 2 pages; page 3+ would repeat page 2

    const result = await run();

    expect(result.listed).toBe(4);
    expect(await db.select().from(trainings)).toHaveLength(4);
  });

  it('writes nothing when content is unchanged, but marks trainings seen', async () => {
    wp.publish(all());
    await run();
    const before = await row(191813);

    const result = await run();

    expect(result).toMatchObject({
      updated: 0,
      unchanged: 4,
      changedSlugs: [],
    });
    const after = await row(191813);
    expect(after.syncedAt).toEqual(before.syncedAt);
    expect(after.lastSeenAt.getTime()).toBeGreaterThan(
      before.lastSeenAt.getTime(),
    );
  });

  it('updates a training that sold out', async () => {
    wp.publish(all());
    await run();
    const open = eventFixture('in-person-open');
    wp.events.set(open.slug, {
      ...open,
      status: 'sold-out',
      availability: 'Sold out',
    });

    const result = await run();

    expect(result).toMatchObject({ updated: 1, unchanged: 3 });
    expect(result.changedSlugs).toEqual([open.slug]);
    expect(await row(open.id)).toMatchObject({
      status: 'sold-out',
      statusText: 'Sold out',
    });
  });

  it('follows a slug rename on the same WordPress id', async () => {
    wp.publish(all());
    await run();
    const open = eventFixture('in-person-open');
    const renamed = {
      ...open,
      slug: 'roanoke-virginia-closed-training-01112027',
    };
    wp.publish([renamed, ...all().slice(1)]);

    const result = await run();

    expect(await db.select().from(trainings)).toHaveLength(4);
    expect(await row(open.id)).toMatchObject({
      slug: renamed.slug,
      previousSlugs: [open.slug],
    });
    expect(result.changedSlugs.sort()).toEqual(
      [open.slug, renamed.slug].sort(),
    );
  });

  it('archives a training that left the calendar, by what its detail says', async () => {
    wp.publish(all());
    await run();
    // Fixtures carry real dates; keep them in the future so the detail decides.
    await db.update(trainings).set({ endDate: '2099-12-31' });
    const open = eventFixture('in-person-open');
    const closed = eventFixture('in-person-closed');
    wp.unlist(open.slug);
    wp.events.delete(open.slug); // 404 → removed
    wp.unlist(closed.slug); // still served → hidden

    const result = await run();

    expect(result).toMatchObject({ archived: 2, status: 'success' });
    expect(await row(open.id)).toMatchObject({ archiveReason: 'removed' });
    expect(await row(closed.id)).toMatchObject({ archiveReason: 'hidden' });
    expect((await row(open.id)).archivedAt).toBeInstanceOf(Date);
  });

  it('archives a training past its end date without calling WordPress', async () => {
    wp.publish(all());
    await run();
    const open = eventFixture('in-person-open');
    await db
      .update(trainings)
      .set({ endDate: '2020-01-01' })
      .where(eq(trainings.wpId, open.id));
    wp.unlist(open.slug);
    wp.eventCalls = [];

    await run();

    expect(await row(open.id)).toMatchObject({ archiveReason: 'past' });
    expect(wp.eventCalls).not.toContain(open.slug);
  });

  it('restores an archived training that comes back', async () => {
    wp.publish(all());
    await run();
    const open = eventFixture('in-person-open');
    wp.unlist(open.slug);
    wp.events.delete(open.slug);
    await run();

    wp.publish(all());
    const result = await run();

    expect(result.restored).toBe(1);
    expect(await row(open.id)).toMatchObject({
      archivedAt: null,
      archiveReason: null,
    });
  });

  it('does not archive anything when a calendar page fails', async () => {
    wp.publish(all(), 2);
    await run();
    wp.failingPages.add(2);

    const result = await run();

    expect(result).toMatchObject({
      status: 'partial',
      calendarComplete: false,
      archived: 0,
    });
    const active = (await db.select().from(trainings)).filter(
      (t) => !t.archivedAt,
    );
    expect(active).toHaveLength(4);
  });

  it('fails the run and keeps all data when the first page fails', async () => {
    wp.publish(all());
    await run();
    wp.failingPages.add(1);

    const result = await run();

    expect(result).toMatchObject({ status: 'failed', fetched: 0 });
    expect(result.errors[0].target).toBe('calendar page 1');
    const active = (await db.select().from(trainings)).filter(
      (t) => !t.archivedAt,
    );
    expect(active).toHaveLength(4);
  });

  it('keeps going when one detail fails', async () => {
    wp.publish(all());
    const webinar = eventFixture('free-webinar');
    wp.events.delete(webinar.slug); // listed, but its detail 404s

    const result = await run();

    expect(result).toMatchObject({ status: 'partial', updated: 3, failed: 1 });
    expect(result.errors[0].target).toBe(`${webinar.id}/${webinar.slug}`);
  });

  it('invalidates the response cache only when something changed', async () => {
    wp.publish(all());
    invalidations.length = 0;

    await run(); // inserts
    expect(invalidations).toHaveLength(1);

    await run(); // nothing changed
    expect(invalidations).toHaveLength(1);
  });

  it('does nothing when another run holds the lock', async () => {
    const busy = new SyncService(
      wp as unknown as WordPressClient,
      new SyncRepository(db),
      { acquire: async () => null } as unknown as Locks,
      cache,
      config,
    );

    expect(await busy.run('schedule')).toBeNull();
    expect(await db.select().from(syncRuns)).toHaveLength(0);
  });
});
