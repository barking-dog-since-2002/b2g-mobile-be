import { type INestApplication, VersioningType } from '@nestjs/common';

/** App-wide HTTP setup, shared by main.ts and the e2e tests. */
export function configureApp(app: INestApplication): INestApplication {
  // Routes are `/v1/...` (controllers declare `version: '1'`).
  app.enableVersioning({ type: VersioningType.URI });
  // Close Redis, the DB pool and a running sync cleanly on SIGTERM.
  app.enableShutdownHooks();
  return app;
}
