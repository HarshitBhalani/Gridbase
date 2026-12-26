import { Module } from '@nestjs/common';
import { DataTables } from './data-tables.js';
import { RecordsService } from './records.service.js';
import { TablesController } from './tables.controller.js';
import { TablesService } from './tables.service.js';

@Module({
  controllers: [TablesController],
  providers: [DataTables, TablesService, RecordsService],
  exports: [DataTables, TablesService, RecordsService],
})
export class TablesModule {}
