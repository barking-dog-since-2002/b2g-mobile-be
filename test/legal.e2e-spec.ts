import type { PGlite } from '@electric-sql/pglite';
import type { INestApplication } from '@nestjs/common';
import { getDrizzleToken } from '@nestjs/drizzle';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { configureApp } from '../src/app.setup.js';
import { CACHE_STORE } from '../src/cache/cache-store.js';
import {
  PRIVACY_LAST_UPDATED,
  privacyPolicyHtml,
} from '../src/legal/privacy-policy.html.js';
import { FakeCacheStore } from '../src/test-support/fake-cache-store.js';
import { createTestDatabase } from '../src/test-support/test-database.js';

process.env.SYNC_ENABLED = 'false';

describe('Privacy page (e2e)', () => {
  let app: INestApplication<App>;
  let client: PGlite;

  beforeAll(async () => {
    const database = await createTestDatabase();
    client = database.client;
    const moduleRef = await Test.createTestingModule({
      imports: [(await import('../src/app.module.js')).AppModule],
    })
      .overrideProvider(getDrizzleToken())
      .useValue(database.db)
      .overrideProvider(CACHE_STORE)
      .useValue(new FakeCacheStore())
      .compile();
    app = configureApp(
      moduleRef.createNestApplication(),
    ) as INestApplication<App>;
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    await client.close();
  });

  it('opens in a browser at /privacy without signing in', async () => {
    const res = await request(app.getHttpServer()).get('/privacy').expect(200);

    expect(res.headers['content-type']).toBe('text/html; charset=utf-8');
    expect(res.headers['content-security-policy']).toContain(
      "default-src 'none'",
    );
    expect(res.text).toBe(privacyPolicyHtml(PRIVACY_LAST_UPDATED));
    expect(res.text).toContain('help@bluetogold.com');
  });

  it('is marked as a draft until it has a date', () => {
    const draft = privacyPolicyHtml(null);
    expect(draft).toContain('Draft: not in effect yet');
    expect(draft).toContain('noindex');

    const live = privacyPolicyHtml('January 15, 2027');
    expect(live).toContain('Last updated: January 15, 2027');
    expect(live).not.toMatch(/draft|noindex/i);
  });
});
