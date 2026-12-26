import { Module } from '@nestjs/common';
import { ENV } from '../config/config.module.js';
import { TablesModule } from '../tables/tables.module.js';
import { FileCleaner } from './file-cleaner.js';
import { FilesController } from './files.controller.js';
import { FilesService, STORAGE } from './files.service.js';
import { createStorage } from './storage.js';

@Module({
  imports: [TablesModule],
  controllers: [FilesController],
  providers: [
    { provide: STORAGE, inject: [ENV], useFactory: createStorage },
    FilesService,
    FileCleaner,
  ],
  exports: [FilesService],
})
export class FilesModule {}
