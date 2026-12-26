import { Module } from '@nestjs/common';
import { AuthModule } from '@thallesp/nestjs-better-auth';
import { createAuth } from './auth/auth.js';
import { ConfigModule, ENV } from './config/config.module.js';
import type { Env } from './config/env.js';
import { DatabaseModule } from './database/database.module.js';
import { PrismaService } from './database/prisma.service.js';
import { HealthController } from './health/health.controller.js';
import { DataTables } from './tables/data-tables.js';
import { RecordsService } from './tables/records.service.js';
import { TablesController } from './tables/tables.controller.js';
import { TablesService } from './tables/tables.service.js';
import { WorkspacesController } from './workspaces/workspaces.controller.js';
import { WorkspacesService } from './workspaces/workspaces.service.js';

@Module({
  imports: [
    ConfigModule,
    DatabaseModule,
    // Also adds a global guard: every route needs a login unless marked @AllowAnonymous().
    AuthModule.forRootAsync({
      inject: [PrismaService, ENV],
      useFactory: (prisma: PrismaService, env: Env) => ({
        auth: createAuth(prisma, env),
        // The browser only calls the web origin, so no other origin needs access.
        disableTrustedOriginsCors: true,
        bodyParser: { json: { limit: '1mb' }, urlencoded: { enabled: false } },
      }),
    }),
  ],
  controllers: [HealthController, WorkspacesController, TablesController],
  providers: [DataTables, WorkspacesService, TablesService, RecordsService],
})
export class AppModule {}
