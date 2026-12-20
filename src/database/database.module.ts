import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DrizzleModule } from '@nestjs/drizzle';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { Env } from '../config/env.js';
import { PostgresLockStoreProvider } from './postgres-lock.store.js';

/**
 * Registers Postgres through Drizzle (inject with
 * `@InjectDrizzle() private readonly db: Database`), and the Postgres store
 * for @nestjs/locks.
 *
 * Migrations are not applied here: run `npm run db:migrate` as a release step
 * (several instances must not migrate concurrently at boot).
 */
@Module({
  imports: [
    DrizzleModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        drizzle,
        connection: {
          connectionString: config.get('DATABASE_URL', { infer: true }),
          max: 10,
        },
      }),
    }),
  ],
  providers: [PostgresLockStoreProvider],
})
export class DatabaseModule {}
