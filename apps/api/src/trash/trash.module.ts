import { Module } from '@nestjs/common';
import { TablesModule } from '../tables/tables.module.js';
import { TrashCleaner } from './trash-cleaner.js';
import { TrashController } from './trash.controller.js';
import { TrashService } from './trash.service.js';

@Module({
  imports: [TablesModule],
  controllers: [TrashController],
  providers: [TrashService, TrashCleaner],
})
export class TrashModule {}
