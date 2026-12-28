import type { PGlite } from '@electric-sql/pglite';
import type { INestApplication } from '@nestjs/common';
import { getDrizzleToken } from '@nestjs/drizzle';
import { Test } from '@nestjs/testing';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { configureApp } from '../src/app.setup.js';
import { createApiDocument } from '../src/app.swagger.js';
import { CACHE_STORE } from '../src/cache/cache-store.js';
import { ResponseCache } from '../src/cache/response-cache.service.js';
import type { Database } from '../src/database/database.js';
import { trainings } from '../src/database/schema.js';
import { SyncRepository } from '../src/sync/sync.repository.js';
import {
  buildNormalizeContext,
  contentHash,
  normalizeTraining,
} from '../src/sync/training.normalizer.js';
import {
  calendarFixture,
  eventFixture,
  type EventFixture,
} from '../src/test-support/fixtures.js';
import { FakeCacheStore } from '../src/test-support/fake-cache-store.js';
import { createTestDatabase } from '../src/test-support/test-database.js';
import { TrainingsRepository } from '../src/trainings/trainings.repository.js';

// The whole app over HTTP, with PGlite in place of Supabase and a fake Redis.
// No sync runs (SYNC_ENABLED=false); the database is seeded from the real
// WordPress fixtures through the sync's own normalizer and repository.

process.env.SYNC_ENABLED = 'false';
process.env.CORS_ORIGINS = 'http://localhost:8081';

const ROANOKE = 'roanoke-virginia-01112027';

describe('Trainings API /v1 (e2e)', () => {
  let app: INestApplication<App>;
  let client: PGlite;
  let db: Database;
  let store: FakeCacheStore;
  let repository: TrainingsRepository;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    ({ db, client } = await createTestDatabase());
    store = new FakeCacheStore();

    const moduleRef = await Test.createTestingModule({
      imports: [(await import('../src/app.module.js')).AppModule],
    })
      .overrideProvider(getDrizzleToken())
      .useValue(db)
      .overrideProvider(CACHE_STORE)
      .useValue(store)
      .compile();
    app = configureApp(
      moduleRef.createNestApplication(),
    ) as INestApplication<App>;
    await app.init();
    repository = app.get(TrainingsRepository);

    await seed(db);
  });

  afterAll(async () => {
    await app.close();
    await client.close();
  });

  // Each test starts with an empty cache, so it sees the database.
  beforeEach(() => app.get(ResponseCache).invalidate());

  describe('GET /v1/trainings', () => {
    it('lists upcoming trainings, oldest start first', async () => {
      const res = await http().get('/v1/trainings').expect(200);

      expect(res.headers['cache-control']).toBe('public, max-age=60');
      expect(res.body.pagination).toEqual({
        page: 1,
        perPage: 20,
        total: 4,
        totalPages: 1,
      });
      const starts = res.body.items.map((i: { startsAt: string }) =>
        Date.parse(i.startsAt),
      );
      expect(starts).toEqual([...starts].sort((a, b) => a - b));
      expect(
        res.body.items.find((i: { slug: string }) => i.slug === ROANOKE),
      ).toEqual({
        slug: ROANOKE,
        kind: 'in-person',
        title: 'Roanoke, Virginia',
        status: 'open',
        statusText: null,
        startDate: '2027-01-11',
        endDate: '2099-12-31',
        timeText: '8:00 AM – 6:00 PM local time',
        startsAt: '2027-01-11T08:00:00-08:00',
        location: { city: 'Roanoke', state: 'Virginia', stateCode: 'VA' },
        displayPrice: '$249.00',
        imageUrl: expect.any(String),
        instructorName: 'Sean Meyer',
        courseNames: ['Mastering Proactive Policing For Patrol'],
      });
    });

    it.each([
      ['kind=in-person', 2],
      ['kind=free-webinar', 1],
      ['state=va', 1],
      ['course=mastering-proactive-policing-for-patrol', 2],
      ['from=2027-01-01', 1],
      ['to=2026-12-31', 3],
    ])('filters by %s', async (query, total) => {
      const res = await http().get(`/v1/trainings?${query}`).expect(200);

      expect(res.body.pagination.total).toBe(total);
      expect(res.body.items).toHaveLength(total);
    });

    it.each([
      ['q=roanoke', ['roanoke-virginia-01112027']],
      ['q=ROANOKE%20%20Virginia', ['roanoke-virginia-01112027']], // case, extra space
      ['q=virginia%20roanoke', ['roanoke-virginia-01112027']], // any order
      ['q=sean%20meyer', ['roanoke-virginia-01112027']], // instructor
      ['q=police%20academy', ['roanoke-virginia-01112027']], // venue
      ['q=fourth%20amendment', [expect.stringContaining('drones')]], // webinar title
      ["q=coeur%20d'alene", [expect.stringContaining('coeur')]], // WP's curly apostrophe
      ['q=coeur%20d%E2%80%99alene', [expect.stringContaining('coeur')]],
      ['q=meyer&kind=live-online', [expect.stringContaining('live-online')]],
      ['q=roanoke%20idaho', []], // every word must match
      ['q=%25', []], // % is a literal, not a wildcard
      ['q=_', []],
    ])('searches with %s', async (query, slugs) => {
      const res = await http().get(`/v1/trainings?${query}`).expect(200);

      expect(res.body.items.map((i: { slug: string }) => i.slug)).toEqual(
        slugs,
      );
      expect(res.body.pagination.total).toBe(slugs.length);
    });

    it('searches course names, in start order', async () => {
      const res = await http().get('/v1/trainings?q=proactive').expect(200);

      expect(res.body.pagination.total).toBe(2);
      expect(
        res.body.items.map((i: { courseNames: string[] }) => i.courseNames),
      ).toEqual([
        ['Mastering Proactive Policing For Patrol'],
        ['Mastering Proactive Policing For Patrol'],
      ]);
    });

    it('treats a blank search as no search', async () => {
      const res = await http().get('/v1/trainings?q=%20%20').expect(200);

      expect(res.body.pagination.total).toBe(4);
    });

    it('caches one search however it is typed', async () => {
      await http().get('/v1/trainings?q=Roanoke').expect(200);
      const reads = vi.spyOn(repository, 'list');
      await http().get('/v1/trainings?q=%20roanoke%20').expect(200);

      expect(reads).not.toHaveBeenCalled();
      reads.mockRestore();
    });

    it('pages', async () => {
      const res = await http()
        .get('/v1/trainings?perPage=3&page=2')
        .expect(200);

      expect(res.body.items).toHaveLength(1);
      expect(res.body.pagination).toEqual({
        page: 2,
        perPage: 3,
        total: 4,
        totalPages: 2,
      });
    });

    it.each([
      'perPage=500',
      'page=0',
      'kind=hybrid',
      'state=Virginia',
      'from=2027-02-01&to=2027-01-01',
      'from=tomorrow',
      `q=${'a'.repeat(101)}`,
      'q=a%20b%20c%20d%20e%20f%20g%20h%20i',
    ])('rejects %s with 400', async (query) => {
      const res = await http().get(`/v1/trainings?${query}`).expect(400);

      expect(res.body).toMatchObject({ statusCode: 400, error: 'Bad Request' });
    });

    it('hides archived trainings', async () => {
      await db
        .update(trainings)
        .set({ archivedAt: new Date(), archiveReason: 'past' })
        .where(eq(trainings.slug, ROANOKE));
      await app.get(ResponseCache).invalidate();

      const res = await http().get('/v1/trainings').expect(200);
      await http().get(`/v1/trainings/${ROANOKE}`).expect(404);

      expect(res.body.pagination.total).toBe(3);
      await db
        .update(trainings)
        .set({ archivedAt: null, archiveReason: null })
        .where(eq(trainings.slug, ROANOKE));
    });
  });

  it('GET /v1/trainings/filters offers only values with upcoming trainings', async () => {
    const res = await http().get('/v1/trainings/filters').expect(200);

    expect(res.body.kinds).toEqual(
      expect.arrayContaining(['free-webinar', 'in-person', 'live-online']),
    );
    expect(res.body.kinds).toHaveLength(3);
    expect(res.body.states).toEqual([
      { label: 'Idaho', value: 'ID' },
      { label: 'Virginia', value: 'VA' },
    ]);
    expect(res.body.courses).toContainEqual({
      label: 'Mastering Proactive Policing For Patrol',
      value: 'mastering-proactive-policing-for-patrol',
    });
  });

  it('GET /v1/trainings/groups returns the first trainings of each kind', async () => {
    const res = await http().get('/v1/trainings/groups?limit=1').expect(200);

    expect(res.body.inPerson).toHaveLength(1);
    expect(res.body.liveOnline).toHaveLength(1);
    expect(res.body.freeWebinar).toHaveLength(1);
    await http().get('/v1/trainings/groups?limit=99').expect(400);
  });

  describe('GET /v1/trainings/:slug', () => {
    it('returns the detail, with the registration link as WordPress gives it', async () => {
      const res = await http().get(`/v1/trainings/${ROANOKE}`).expect(200);

      expect(res.body).toMatchObject({
        slug: ROANOKE,
        kind: 'in-person',
        status: 'open',
        startsAt: '2027-01-11T08:00:00-08:00',
        location: { city: 'Roanoke', stateCode: 'VA' },
        registration: {
          open: true,
          url: expect.stringContaining(`/product/${ROANOKE}`),
        },
        tickets: [
          { name: expect.any(String), price: '$249.00', soldOut: false },
        ],
        instructor: { name: 'Sean Meyer' },
        courses: [
          {
            name: 'Mastering Proactive Policing For Patrol',
            slug: 'mastering-proactive-policing-for-patrol',
          },
        ],
        webinar: null,
        shareUrl: `https://bluetogold.com/training/${ROANOKE}`,
      });
    });

    it('returns webinar details and no location for a webinar', async () => {
      const webinar = eventFixture('free-webinar');
      const res = await http().get(`/v1/trainings/${webinar.slug}`).expect(200);

      expect(res.body.kind).toBe('free-webinar');
      expect(res.body.location).toBeNull();
      expect(res.body.webinar).toMatchObject({ isRaffle: false });
    });

    it('resolves a former slug to the current training', async () => {
      await db
        .update(trainings)
        .set({ previousSlugs: ['roanoke-old-slug'] })
        .where(eq(trainings.slug, ROANOKE));

      const res = await http()
        .get('/v1/trainings/roanoke-old-slug')
        .expect(200);

      expect(res.body.slug).toBe(ROANOKE);
    });

    it.each(['no-such-training', 'UPPER_CASE', 'a'.repeat(300)])(
      'answers 404 for %s',
      async (slug) => {
        const res = await http().get(`/v1/trainings/${slug}`).expect(404);

        expect(res.body).toEqual({
          statusCode: 404,
          message: 'Training not found',
          error: 'Not Found',
        });
      },
    );
  });

  describe('caching', () => {
    it('answers a burst of identical requests with one database query', async () => {
      const list = vi.spyOn(repository, 'list');

      const responses = await Promise.all(
        Array.from({ length: 30 }, () =>
          http().get('/v1/trainings?kind=in-person'),
        ),
      );
      await http().get('/v1/trainings?kind=in-person').expect(200);

      expect(responses.every((r) => r.status === 200)).toBe(true);
      expect(list).toHaveBeenCalledTimes(1);
      list.mockRestore();
    });

    it('treats the same query in another order as the same key', async () => {
      const list = vi.spyOn(repository, 'list');

      await http().get('/v1/trainings?kind=in-person&state=VA').expect(200);
      await http().get('/v1/trainings?state=VA&kind=in-person').expect(200);

      expect(list).toHaveBeenCalledTimes(1);
      list.mockRestore();
    });

    it('caches "not found", so spamming a bad slug stays off the database', async () => {
      const find = vi.spyOn(repository, 'findBySlug');

      for (let i = 0; i < 10; i++) {
        await http().get('/v1/trainings/no-such-training').expect(404);
      }

      expect(find).toHaveBeenCalledTimes(1);
      find.mockRestore();
    });

    it('reads the database again after a sync invalidates the cache', async () => {
      const find = vi.spyOn(repository, 'findBySlug');
      await http().get(`/v1/trainings/${ROANOKE}`).expect(200);
      await db
        .update(trainings)
        .set({ status: 'sold-out', statusText: 'Sold out' })
        .where(eq(trainings.slug, ROANOKE));

      const stale = await http().get(`/v1/trainings/${ROANOKE}`).expect(200);
      await app.get(ResponseCache).invalidate(); // what the sync does after a change
      const fresh = await http().get(`/v1/trainings/${ROANOKE}`).expect(200);

      expect(stale.body.status).toBe('open');
      expect(fresh.body.status).toBe('sold-out');
      expect(find).toHaveBeenCalledTimes(2);
      find.mockRestore();
      await db
        .update(trainings)
        .set({ status: 'open', statusText: null })
        .where(eq(trainings.slug, ROANOKE));
    });

    it('keeps serving from the database when Redis is down', async () => {
      store.down = true;
      try {
        await http().get('/v1/trainings?kind=live-online').expect(200);
        await http().get(`/v1/trainings/${ROANOKE}`).expect(200);
      } finally {
        store.down = false;
      }
    });
  });

  describe('CORS', () => {
    const origin = 'http://localhost:8081';

    it('answers the browser preflight for an allowed origin', async () => {
      const res = await http()
        .options('/v1/trainings')
        .set('Origin', origin)
        .set('Access-Control-Request-Method', 'GET')
        .set('Access-Control-Request-Headers', 'if-none-match')
        .expect(204);

      expect(res.headers['access-control-allow-origin']).toBe(origin);
      expect(res.headers['access-control-allow-methods']).toBe('GET,HEAD');
      expect(res.headers['access-control-allow-headers']).toBe(
        'Accept,Authorization,If-None-Match',
      );
      expect(res.headers['access-control-max-age']).toBe('600');
    });

    it('lets an allowed origin read responses and their ETag', async () => {
      const res = await http()
        .get('/v1/trainings?perPage=1')
        .set('Origin', origin)
        .expect(200);

      expect(res.headers['access-control-allow-origin']).toBe(origin);
      expect(res.headers['access-control-expose-headers']).toBe('ETag');
      expect(res.headers.vary).toMatch(/Origin/);
      expect(res.headers['access-control-allow-credentials']).toBeUndefined();
    });

    it('gives other origins no CORS headers', async () => {
      const res = await http()
        .get('/v1/trainings?perPage=1')
        .set('Origin', 'https://evil.example')
        .expect(200);

      expect(res.headers['access-control-allow-origin']).toBeUndefined();
    });
  });

  describe('OpenAPI document', () => {
    it('documents every route with its parameters and responses', () => {
      const doc = createApiDocument(app);
      expect(Object.keys(doc.paths).sort()).toEqual([
        '/v1/me',
        '/v1/trainings',
        '/v1/trainings/filters',
        '/v1/trainings/groups',
        '/v1/trainings/{slug}',
      ]);

      const list = doc.paths['/v1/trainings']?.get;
      const params = Object.fromEntries(
        (list?.parameters ?? []).map((p) => ['name' in p ? p.name : '', p]),
      );
      expect(Object.keys(params).sort()).toEqual(
        [
          'course',
          'from',
          'kind',
          'page',
          'perPage',
          'q',
          'state',
          'to',
        ].sort(),
      );
      expect(params.kind).toMatchObject({
        in: 'query',
        required: false,
        schema: { enum: ['in-person', 'live-online', 'free-webinar'] },
      });
      expect(Object.keys(list?.responses ?? {}).sort()).toEqual(['200', '400']);

      const detail = doc.paths['/v1/trainings/{slug}']?.get?.responses;
      expect(detail?.['200']).toMatchObject({
        content: {
          'application/json': {
            schema: { properties: { registration: { type: 'object' } } },
          },
        },
      });
      expect(detail).toHaveProperty('404');
    });
  });
});

/**
 * The four real fixtures, saved the way the sync saves them. End dates move to
 * 2099 so the trainings stay "upcoming" whatever day the tests run.
 */
async function seed(db: Database): Promise<void> {
  const context = buildNormalizeContext(calendarFixture().filters);
  const repository = new SyncRepository(db);
  const names: EventFixture[] = [
    'in-person-open',
    'in-person-closed',
    'live-online',
    'free-webinar',
  ];
  for (const name of names) {
    const training = normalizeTraining(eventFixture(name), context);
    await repository.save(training, {
      contentHash: contentHash(training),
      previousSlugs: [],
      now: new Date(),
    });
  }
  await db.update(trainings).set({ endDate: '2099-12-31' });
}
