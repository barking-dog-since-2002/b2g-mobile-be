import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { join } from 'node:path';
import type { Database } from '../database/database.js';

/** An in-process Postgres with the real migrations applied. */
export async function createTestDatabase(): Promise<{
  db: Database;
  client: PGlite;
}> {
  const client = new PGlite();
  const db = drizzle({ client });
  await migrate(db, {
    migrationsFolder: join(import.meta.dirname, '..', '..', 'drizzle'),
  });
  return { db: db as unknown as Database, client };
}
