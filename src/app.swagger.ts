import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

export const DOCS_PATH = 'docs';

/** Builds the OpenAPI document from the controllers' decorators. */
export function createApiDocument(app: INestApplication) {
  const config = new DocumentBuilder()
    .setTitle('Blue to Gold mobile API')
    .setDescription(
      'Backend for the Blue to Gold mobile app. Trainings are synced from ' +
        'WordPress every 10 minutes; in-person times are local to the city, ' +
        'online times are Pacific.',
    )
    .setVersion('1')
    .addBearerAuth()
    .build();
  return SwaggerModule.createDocument(app, config);
}

/** Swagger UI at `/docs`, the JSON document at `/docs-json`. */
export function setupSwagger(app: INestApplication): void {
  SwaggerModule.setup(DOCS_PATH, app, () => createApiDocument(app));
}
