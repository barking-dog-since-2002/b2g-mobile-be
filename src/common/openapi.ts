import { applyDecorators } from '@nestjs/common';
import { ApiQuery, type SchemaObject } from '@nestjs/swagger';
import { z } from 'zod';

// The Zod schemas are the source of truth for the API docs: query parameters
// and response bodies in Swagger are generated from them, so they can't drift.

/** A Zod schema as an OpenAPI 3.0 schema (`io: 'input'` for what clients send). */
export function openApiSchema(
  schema: z.ZodType,
  io: 'input' | 'output' = 'output',
): SchemaObject {
  const { $schema: _, ...json } = z.toJSONSchema(schema, {
    target: 'openapi-3.0',
    io,
    unrepresentable: 'any',
    // `format: date` / `date-time` says it; Zod's full regex only adds noise.
    override: ({ jsonSchema }) => {
      if (jsonSchema.format) delete jsonSchema.pattern;
    },
  }) as Record<string, unknown>;
  return json as SchemaObject;
}

/** `@ApiQuery` for every field of a Zod object schema used with `@Query(new SchemaPipe(...))`. */
export function ApiQueryFrom(schema: z.ZodType): MethodDecorator {
  const json = openApiSchema(schema, 'input');
  const required = new Set(json.required ?? []);
  return applyDecorators(
    ...Object.entries(json.properties ?? {}).map(([name, property]) => {
      const { description, ...propertySchema } = property as SchemaObject;
      // Patterns describe the value after trimming and case changes (`va` is
      // accepted as `VA`), and the date regex is noise: the description and
      // `format` say what to send.
      delete propertySchema.pattern;
      return ApiQuery({
        name,
        required: required.has(name),
        description,
        schema: propertySchema,
      });
    }),
  );
}
