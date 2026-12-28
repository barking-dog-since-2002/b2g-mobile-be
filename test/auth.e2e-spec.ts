import { ClerkAPIResponseError } from '@clerk/backend/errors';
import type { PGlite } from '@electric-sql/pglite';
import {
  Controller,
  Get,
  type INestApplication,
  UseGuards,
} from '@nestjs/common';
import { getDrizzleToken } from '@nestjs/drizzle';
import { Test } from '@nestjs/testing';
import { generateKeyPairSync, type KeyObject, sign } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { configureApp } from '../src/app.setup.js';
import { CLERK_USERS } from '../src/auth/clerk.client.js';
import { StaffOnlyGuard } from '../src/auth/staff-only.guard.js';
import { CACHE_STORE } from '../src/cache/cache-store.js';
import { FakeCacheStore } from '../src/test-support/fake-cache-store.js';
import { createTestDatabase } from '../src/test-support/test-database.js';

// Real token checks (Clerk's verifyToken with a test key pair); only Clerk's user
// lookup is faked. Nothing calls Clerk.

const keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
const otherKeys = generateKeyPairSync('rsa', { modulusLength: 2048 });

process.env.SYNC_ENABLED = 'false';
process.env.CORS_ORIGINS = 'http://localhost:8081';
process.env.CLERK_SECRET_KEY = 'sk_test_not_a_real_key';
process.env.CLERK_JWT_KEY = keys.publicKey
  .export({ type: 'spki', format: 'pem' })
  .toString();

/** How Clerk marks session tokens (`cat` in the JWT header). */
const SESSION_TOKEN = 'cl_B7d4PD111AAA';

const b64 = (value: object) =>
  Buffer.from(JSON.stringify(value)).toString('base64url');

function token(
  claims: Record<string, unknown> = {},
  key: KeyObject = keys.privateKey,
  cat = SESSION_TOKEN,
) {
  const now = Math.floor(Date.now() / 1000);
  const body = `${b64({ alg: 'RS256', typ: 'JWT', kid: 'test', cat })}.${b64({
    iss: 'https://clerk.example.test',
    sub: 'user_student',
    sid: 'sess_1',
    iat: now - 10,
    nbf: now - 10,
    exp: now + 60,
    ...claims,
  })}`;
  return `${body}.${sign('sha256', Buffer.from(body), key).toString('base64url')}`;
}

const person = (id: string, extra: object = {}) => ({
  id,
  banned: false,
  publicMetadata: {},
  unsafeMetadata: {},
  primaryEmailAddress: {
    emailAddress: 'Officer@Example.test',
    verification: { status: 'verified' },
  },
  ...extra,
});

const PEOPLE: Record<string, object> = {
  user_student: person('user_student'),
  user_staff: person('user_staff', { publicMetadata: { role: 'staff' } }),
  user_sneaky: person('user_sneaky', { unsafeMetadata: { role: 'staff' } }),
  user_banned: person('user_banned', { banned: true }),
  user_unverified: person('user_unverified', {
    primaryEmailAddress: {
      emailAddress: 'someone@example.test',
      verification: { status: 'unverified' },
    },
  }),
  user_no_email: person('user_no_email', { primaryEmailAddress: null }),
};

@Controller({ path: 'staff-probe', version: '1' })
class StaffProbeController {
  @Get()
  @UseGuards(StaffOnlyGuard)
  probe() {
    return { ok: true };
  }
}

describe('Sign-in (e2e)', () => {
  let app: INestApplication<App>;
  let client: PGlite;
  const getUser = vi.fn();
  const get = (path: string, bearer?: string) => {
    const req = request(app.getHttpServer()).get(path);
    return bearer ? req.set('Authorization', `Bearer ${bearer}`) : req;
  };

  beforeAll(async () => {
    const database = await createTestDatabase();
    client = database.client;
    const moduleRef = await Test.createTestingModule({
      imports: [(await import('../src/app.module.js')).AppModule],
      controllers: [StaffProbeController],
    })
      .overrideProvider(getDrizzleToken())
      .useValue(database.db)
      .overrideProvider(CACHE_STORE)
      .useValue(new FakeCacheStore())
      .overrideProvider(CLERK_USERS)
      .useValue({ getUser })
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

  beforeEach(() => {
    getUser.mockReset().mockImplementation(async (id: string) => {
      if (PEOPLE[id]) return PEOPLE[id];
      throw new ClerkAPIResponseError('Not found', { data: [], status: 404 });
    });
  });

  it('returns the signed-in user, never cached', async () => {
    const res = await get('/v1/me', token()).expect(200);
    expect(res.body).toEqual({
      id: 'user_student',
      email: 'officer@example.test',
      role: 'student',
    });
    expect(res.headers['cache-control']).toBe('private, no-store');
  });

  it.each([
    ['no token', () => undefined],
    ['nonsense', () => 'nonsense'],
    [
      'an expired token',
      () => token({ exp: Math.floor(Date.now() / 1000) - 60 }),
    ],
    ['a token signed by someone else', () => token({}, otherKeys.privateKey)],
    [
      'a changed token',
      () => {
        const [header, , signature] = token().split('.');
        const [, payload] = token({ sub: 'user_staff' }).split('.');
        return `${header}.${payload}.${signature}`;
      },
    ],
    [
      'a token from another website',
      () => token({ azp: 'https://evil.example' }),
    ],
    [
      'a machine token, not a session',
      () => token({}, keys.privateKey, 'cl_B7d4PD333AAA'),
    ],
    ['a deleted user', () => token({ sub: 'user_deleted' })],
    ['a banned user', () => token({ sub: 'user_banned' })],
  ])('answers 401 to %s', async (_, bearer) => {
    await get('/v1/me', bearer()).expect(401);
  });

  it('accepts a token from our own web build', async () => {
    await get('/v1/me', token({ azp: 'http://localhost:8081' })).expect(200);
  });

  it.each(['user_unverified', 'user_no_email'])(
    'answers 403 without a verified email (%s)',
    async (sub) => {
      await get('/v1/me', token({ sub })).expect(403);
    },
  );

  it('answers 503, not 401, when Clerk is down', async () => {
    getUser.mockRejectedValue(new Error('network'));
    await get('/v1/me', token()).expect(503);
  });

  it('lets only staff into staff routes, by public metadata', async () => {
    await get('/v1/staff-probe').expect(401);
    await get('/v1/staff-probe', token()).expect(403);
    await get('/v1/staff-probe', token({ sub: 'user_sneaky' })).expect(403);
    await get('/v1/staff-probe', token({ sub: 'user_staff' })).expect(200);
  });

  it('keeps trainings public, even with a bad token', async () => {
    await get('/v1/trainings').expect(200);
    await get('/v1/trainings', 'nonsense').expect(200);
    expect(getUser).not.toHaveBeenCalled();
  });
});
