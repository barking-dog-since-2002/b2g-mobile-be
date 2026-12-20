import { defineConfig } from 'drizzle-kit';

// drizzle-kit doesn't read .env by itself.
try {
  process.loadEnvFile('.env');
} catch {
  // No .env file: rely on the environment.
}

// Supabase: the app uses the transaction pooler (port 6543), which is not
// meant for DDL. Migrations use MIGRATION_DATABASE_URL (session pooler on
// port 5432, or the direct connection) when it is set.
const url = process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL;

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/database/schema.ts',
  out: './drizzle',
  dbCredentials: { url: url ?? '' },
});
