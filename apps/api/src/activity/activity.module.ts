import { Module } from '@nestjs/common';
import { TablesModule } from '../tables/tables.module.js';
import { ActivityController } from './activity.controller.js';
import { ActivityService } from './activity.service.js';
import { HistoryCleaner } from './history-cleaner.js';

@Module({
  imports: [TablesModule],
  controllers: [ActivityController],
  providers: [ActivityService, HistoryCleaner],
})
export class ActivityModule {}
