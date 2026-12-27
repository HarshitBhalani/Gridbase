import { Module } from '@nestjs/common';
import { AuthModule } from '@thallesp/nestjs-better-auth';
import { ActivityModule } from './activity/activity.module.js';
import { AiModule } from './ai/ai.module.js';
import { createAuth } from './auth/auth.js';
import { AutomationsModule } from './automations/automations.module.js';
import { ConfigModule, ENV } from './config/config.module.js';
import type { Env } from './config/env.js';
import { DatabaseModule } from './database/database.module.js';
import { PrismaService } from './database/prisma.service.js';
import { FilesModule } from './files/files.module.js';
import { FormsModule } from './forms/forms.module.js';
import { HealthController } from './health/health.controller.js';
import { InterfacesModule } from './interfaces/interfaces.module.js';
import { PublicApiModule } from './public-api/public-api.module.js';
import { SettingsController } from './settings/settings.controller.js';
import { TablesModule } from './tables/tables.module.js';
import { TrashModule } from './trash/trash.module.js';
import { TeamController } from './workspaces/team.controller.js';
import { TeamService } from './workspaces/team.service.js';
import { WorkspacesController } from './workspaces/workspaces.controller.js';
import { WorkspacesService } from './workspaces/workspaces.service.js';

@Module({
  imports: [
    ConfigModule,
    DatabaseModule,
    TablesModule,
    FilesModule,
    PublicApiModule,
    InterfacesModule,
    FormsModule,
    AutomationsModule,
    AiModule,
    ActivityModule,
    TrashModule,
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
  controllers: [HealthController, SettingsController, WorkspacesController, TeamController],
  providers: [WorkspacesService, TeamService],
})
export class AppModule {}
