import { Module } from '@nestjs/common';
import { TablesModule } from '../tables/tables.module.js';
import { AiController } from './ai.controller.js';
import { AiService } from './ai.service.js';
import { Claude } from './claude.js';

@Module({
  imports: [TablesModule],
  controllers: [AiController],
  providers: [AiService, Claude],
})
export class AiModule {}
