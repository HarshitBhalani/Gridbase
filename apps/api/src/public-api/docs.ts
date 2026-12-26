import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import type { Env } from '../config/env.js';
import { PublicApiModule } from './public-api.module.js';

/** Serves the API reference at /api/v1/docs. It is made from the routes and their schemas. */
export function setupDocs(app: NestExpressApplication, env: Env) {
  const description = `
Read and change the records of a base from your own app.

- Create a key on the API page of a base, and send it as \`Authorization: Bearer <key>\`.
- Use the key on a server only. Anyone who has it can use the base.
- Refer to fields and select choices by name or by ID. Answers use names, or IDs with \`?keys=id\`.
- Each key can send ${env.API_RATE_PER_SECOND} requests per second, and each workspace
  ${env.API_RATE_PER_DAY} per day (UTC). After that the answer is \`429\`, and \`Retry-After\` says how
  many seconds to wait.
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
