import { Module } from '@nestjs/common';
import { DataTables } from './data-tables.js';
import { RecordEvents } from './record-events.js';
import { RecordsService } from './records.service.js';
import { TablesController } from './tables.controller.js';
import { TablesService } from './tables.service.js';
import { ViewsController } from './views.controller.js';
import { ViewsService } from './views.service.js';

@Module({
  controllers: [TablesController, ViewsController],
  providers: [DataTables, TablesService, RecordsService, RecordEvents, ViewsService],
  exports: [DataTables, TablesService, RecordsService, RecordEvents],
})
export class TablesModule {}
