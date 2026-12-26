import { Module } from '@nestjs/common';
import { TablesModule } from '../tables/tables.module.js';
import { FormsController } from './forms.controller.js';
import { FormsService } from './forms.service.js';
import { OpenFormsController } from './open-forms.controller.js';

@Module({
  imports: [TablesModule],
  controllers: [FormsController, OpenFormsController],
  providers: [FormsService],
})
export class FormsModule {}
