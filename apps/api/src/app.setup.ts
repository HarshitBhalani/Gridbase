import { StandardSchemaValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import { webAppOnly } from './common/web-app-only.js';
import { ENV } from './config/config.module.js';
import type { Env } from './config/env.js';
import { setupDocs } from './public-api/docs.js';

/** Better Auth reads the raw body itself; its module adds the parsers back for other routes. */
export const appOptions = { bodyParser: false };

/** Settings shared by the real server and the e2e tests. */
export function configureApp(app: NestExpressApplication) {
  const env = app.get<Env>(ENV);
  // Makes request.ip the address of the visitor instead of the proxy.
  app.set('trust proxy', env.PROXY_SECRET ? true : env.TRUSTED_PROXIES);
  if (env.PROXY_SECRET) app.use(webAppOnly(env.PROXY_SECRET, env.WEB_URL));
  app.setGlobalPrefix('api');
  app.use(helmet());
  app.useGlobalPipes(new StandardSchemaValidationPipe());
  app.enableShutdownHooks();
  setupDocs(app, env);
}
