import type { PgAsyncDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';

/**
 * The injected database type: `@InjectDrizzle() private readonly db: Database`.
 * Driver-neutral, so the same code runs on node-postgres (app) and PGlite (tests).
 */
export type Database = PgAsyncDatabase<PgQueryResultHKT>;
