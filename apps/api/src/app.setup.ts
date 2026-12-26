import type { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';

/** Settings shared by the real server and the e2e tests. */
export function configureApp(app: NestExpressApplication) {
  app.setGlobalPrefix('api');
  app.use(helmet());
  app.enableShutdownHooks();
}
