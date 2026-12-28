import { type INestApplication, VersioningType } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from './config/env.js';

/** App-wide HTTP setup, shared by main.ts and the e2e tests. */
export function configureApp(app: INestApplication): INestApplication {
  const config = app.get<ConfigService<Env, true>>(ConfigService);
  // Routes are `/v1/...` (controllers declare `version: '1'`).
  app.enableVersioning({ type: VersioningType.URI });

  // Browsers (the app's web build) may read responses only from these origins.
  // Read-only API: no cookies (sign-in is a bearer token), GET/HEAD only; ETag readable for If-None-Match.
  const origins = config.get('CORS_ORIGINS', { infer: true });
  if (origins.length > 0) {
    app.enableCors({
      origin: origins,
      methods: ['GET', 'HEAD'],
      allowedHeaders: ['Accept', 'Authorization', 'If-None-Match'],
      exposedHeaders: ['ETag'],
      maxAge: 600,
    });
  }

  // Close Redis, the DB pool and a running sync cleanly on SIGTERM.
  app.enableShutdownHooks();
  return app;
}
