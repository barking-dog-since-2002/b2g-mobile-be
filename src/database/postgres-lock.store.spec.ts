import { lockStoreContract } from '@nestjs/locks/testing';
import type { PGlite } from '@electric-sql/pglite';
import { createTestDatabase } from '../test-support/test-database.js';
import { PostgresLockStore } from './postgres-lock.store.js';

// The official @nestjs/locks contract: atomic acquire, compare-and-set renew
// and release, expiry on the database clock, growing fencing tokens.
describe('PostgresLockStore (LockStore contract, PGlite)', () => {
  let client: PGlite;
  let store: PostgresLockStore;

  beforeAll(async () => {
    const test = await createTestDatabase();
    client = test.client;
    store = new PostgresLockStore(test.db);
  });

  afterAll(() => client.close());

  for (const { name, run } of lockStoreContract(() => store, {
    ttl: 1000,
    concurrent: true,
  })) {
    it(name, run, 30_000);
  }
});
