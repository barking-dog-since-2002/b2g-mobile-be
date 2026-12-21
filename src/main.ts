import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { AppModule, ObserveInstrument } from './app.module.js';
import { configureApp } from './app.setup.js';
import { setupSwagger } from './app.swagger.js';
import type { Env } from './config/env.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    instrument: ObserveInstrument,
  });
  configureApp(app);
  const config = app.get<ConfigService<Env, true>>(ConfigService);
  const docsEnabled =
    config.get('DOCS_ENABLED', { infer: true }) ??
    config.get('NODE_ENV', { infer: true }) !== 'production';
  if (docsEnabled) setupSwagger(app);
  await app.listen(config.get('PORT', { infer: true }));
}
await bootstrap();
