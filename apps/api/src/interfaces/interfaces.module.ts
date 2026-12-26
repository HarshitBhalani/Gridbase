import { Module } from '@nestjs/common';
import { FilesModule } from '../files/files.module.js';
import { TablesModule } from '../tables/tables.module.js';
import { ElementDataService } from './element-data.service.js';
import { InterfacesController } from './interfaces.controller.js';
import { InterfacesService } from './interfaces.service.js';
import { SharedInterfacesController } from './shared-interfaces.controller.js';

@Module({
  imports: [TablesModule, FilesModule],
  controllers: [InterfacesController, SharedInterfacesController],
  providers: [InterfacesService, ElementDataService],
})
export class InterfacesModule {}
