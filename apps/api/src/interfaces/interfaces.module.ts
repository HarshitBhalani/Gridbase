import { Module } from '@nestjs/common';
import { TablesModule } from '../tables/tables.module.js';
import { ElementDataService } from './element-data.service.js';
import { InterfacesController } from './interfaces.controller.js';
import { InterfacesService } from './interfaces.service.js';
import { SharedInterfacesController } from './shared-interfaces.controller.js';

@Module({
  imports: [TablesModule],
  controllers: [InterfacesController, SharedInterfacesController],
  providers: [InterfacesService, ElementDataService],
})
export class InterfacesModule {}
