import { FIELD_TYPES, isComputed, operatorsOf, type FieldType } from '@gridbase/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import type { Env } from '../config/env.js';
import { PublicApiModule } from './public-api.module.js';

const TIME = '2026-12-31T09:30:00.000Z';
const PERSON = { id: 'kX2v…', name: 'Asha' };
const RESULT = 'A value of the type in `resultType`.';

/** An example for the cells of each type, and what else to know about them. */
const cells: Record<FieldType, [example: unknown, note?: string]> = {
  TEXT: ['Website'],
  NUMBER: [1250.5, 'Percentages are fractions (0.25 is 25%), and durations are in seconds.'],
  DATE: ['2026-12-31'],
  DATETIME: [TIME, 'Answers are in UTC.'],
  CHECKBOX: [true, 'Never null.'],
  SELECT: ['Active', 'A choice.'],
  MULTISELECT: [['Design', 'Shop'], 'A list of choices.'],
  USER: [PERSON, 'A person of the workspace. To write it, the ID is enough.'],
  FILES: [
    [{ id: 'file_…', name: 'logo.png', type: 'image/png', size: 4096, url: 'https://…' }],
    'Upload a file first, then write a list with its `id`.',
  ],
  LINK: [
    [{ id: 'rec_…', name: 'Harbor Coffee' }],
    'Records of another table. To write it, a list of their IDs is enough: `["rec_…"]`.',
  ],
  FORMULA: [2501, RESULT],
  ROLLUP: [3750.5, RESULT],
  LOOKUP: [['asha@example.com'], 'A list of values of the type in `resultType`.'],
  BUTTON: ['https://example.com/orders/7', 'The address that it opens.'],
  AUTONUMBER: [7],
  CREATED_AT: [TIME],
  UPDATED_AT: [TIME],
  CREATED_BY: [PERSON, 'A person, an API key or a form.'],
  UPDATED_BY: [PERSON, 'A person, an API key or a form.'],
};

const code = (text: string) => `\`${text}\``;

function toRow(type: FieldType): string {
  const [example, note] = cells[type];
  const notes = [isComputed(type) && '**Read-only.**', note].filter(Boolean).join(' ');
  const operators =
    type === 'FORMULA' || type === 'ROLLUP'
      ? 'Those of its `resultType`'
      : operatorsOf({ type }).map(code).join(', ');
  return `| ${[code(type), code(JSON.stringify(example)), notes, operators].join(' | ')} |`;
}

/** Serves the API reference at /api/v1/docs. It is made from the routes and their schemas. */
export function setupDocs(app: NestExpressApplication, env: Env) {
  const description = `
Read and change the records of a base from your own app.

- Create a key on the API page of a base, and send it as \`Authorization: Bearer <key>\`.
- Use the key on a server only. Anyone who has it can use the base.
- Refer to fields and choices by name or by ID. Answers use names, or IDs with \`?keys=id\`.
- Each key can send ${env.API_RATE_PER_SECOND} requests per second, and each workspace
  ${env.API_RATE_PER_DAY} per day (UTC). After that the answer is \`429\`, and \`Retry-After\` says how
  many seconds to wait.

### Field types

Cells look the same in requests and answers. Gridbase works out the read-only ones by itself.

| Type | Example | Notes | Filter by |
| --- | --- | --- | --- |
${FIELD_TYPES.map(toRow).join('\n')}
`;
  const config = new DocumentBuilder()
    .setTitle('Gridbase API')
    .setVersion('1')
    .setDescription(description)
    .addServer(env.WEB_URL)
    .addBearerAuth({ type: 'http', scheme: 'bearer', description: 'Your API key' })
    .build();
  const document = SwaggerModule.createDocument(app, config, {
    include: [PublicApiModule],
    operationIdFactory: (_controller, method) => method,
  });
  SwaggerModule.setup('api/v1/docs', app, document, {
    jsonDocumentUrl: 'api/v1/openapi.json',
    raw: ['json'],
    customSiteTitle: 'Gridbase API',
  });
}
