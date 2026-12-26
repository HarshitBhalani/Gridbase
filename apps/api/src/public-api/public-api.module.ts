import { Module } from '@nestjs/common';
import { TablesModule } from '../tables/tables.module.js';
import { ApiKeysController } from './api-keys.controller.js';
import { ApiKeysService } from './api-keys.service.js';
import { PublicApiController } from './public-api.controller.js';
import { RequestLog } from './request-log.js';

@Module({
  imports: [TablesModule],
  controllers: [ApiKeysController, PublicApiController],
  providers: [ApiKeysService, RequestLog],
})
export class PublicApiModule {}
