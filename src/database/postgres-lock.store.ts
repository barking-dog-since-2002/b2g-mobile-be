import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import {
  type LockAcquireResult,
  type LockStore,
  LocksStorage,
} from '@nestjs/locks';
import { sql } from 'drizzle-orm';
import type { Database } from './database.js';

/**
 * `@nestjs/locks` store on the `distributed_locks` table. Each method is one
 * atomic statement, and expiry is measured with the database clock
 * (`clock_timestamp()`), so every instance agrees on when a lease ends.
 */
export class PostgresLockStore implements LockStore {
  constructor(private readonly db: Database) {}

  async acquire(
    key: string,
    owner: string,
    ttl: number,
  ): Promise<LockAcquireResult> {
    // Insert a new lease, or take over an expired one. The WHERE re-checks
    // expiry under the row lock, so of many racing callers only one wins.
    const result = await this.db.execute(sql`
      insert into distributed_locks (key, owner, fencing_token, expires_at)
      values (
        ${key}, ${owner}, nextval('lock_fencing_seq'),
        clock_timestamp() + ${ttl}::double precision * interval '1 millisecond'
      )
      on conflict (key) do update
        set owner = excluded.owner,
            fencing_token = excluded.fencing_token,
            expires_at = excluded.expires_at
        where distributed_locks.expires_at <= clock_timestamp()
      returning fencing_token
    `);
    const row = rowsOf<{ fencing_token: string | number }>(result)[0];
    return row
      ? { acquired: true, fencingToken: Number(row.fencing_token) }
      : { acquired: false };
  }

  async renew(key: string, owner: string, ttl: number): Promise<boolean> {
    const result = await this.db.execute(sql`
      update distributed_locks
        set expires_at = clock_timestamp() + ${ttl}::double precision * interval '1 millisecond'
        where key = ${key} and owner = ${owner} and expires_at > clock_timestamp()
      returning key
    `);
    return rowsOf(result).length > 0;
  }

  async release(key: string, owner: string): Promise<boolean> {
    const result = await this.db.execute(sql`
      delete from distributed_locks
        where key = ${key} and owner = ${owner} and expires_at > clock_timestamp()
      returning key
    `);
    return rowsOf(result).length > 0;
  }
}

/** Registers the Postgres store with @nestjs/locks. */
@Injectable()
export class PostgresLockStoreProvider extends PostgresLockStore {
  constructor(@InjectDrizzle() db: Database, storage: LocksStorage) {
    super(db);
    storage.registerSource(this);
  }
}

function rowsOf<T>(result: unknown): T[] {
  // node-postgres and PGlite both return `{ rows }`.
  return (result as { rows: T[] }).rows;
}
