import { Module } from '@nestjs/common';
import { FilesModule } from '../files/files.module.js';
import { TablesModule } from '../tables/tables.module.js';
import { AutomationsController } from './automations.controller.js';
import { AutomationsService } from './automations.service.js';
import { Dispatcher } from './dispatcher.js';

@Module({
  imports: [TablesModule, FilesModule],
  controllers: [AutomationsController],
  providers: [AutomationsService, Dispatcher],
})
export class AutomationsModule {}
