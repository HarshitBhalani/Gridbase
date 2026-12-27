import {
  createFieldInput,
  createRecordsInput,
  fieldOrderInput,
  idParam,
  listRecordsQuery,
  nameInput,
  queryRecordsInput,
  recordIdsInput,
  updateFieldInput,
  updateRecordsInput,
  type CreateRecordsInput,
  type FieldOrderInput,
  type ListRecordsQuery,
  type NameInput,
  type QueryRecordsInput,
  type RecordIdsInput,
  type TableWithViews,
  type UpdateFieldInput,
  type UpdateRecordsInput,
} from '@gridbase/shared';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UseInterceptors,
} from '@nestjs/common';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import type { z } from 'zod';
import { RecordQueue } from '../common/limits.js';
import { RecordsService } from './records.service.js';
import { TablesService } from './tables.service.js';
import { ViewsService } from './views.service.js';

const Id = () => Param('id', { schema: idParam });

@Controller()
export class TablesController {
  constructor(
    private readonly tables: TablesService,
    private readonly records: RecordsService,
    private readonly views: ViewsService,
  ) {}

  @Post('bases/:id/tables')
  create(
    @Session() { user }: UserSession,
    @Id() id: string,
    @Body({ schema: nameInput }) body: NameInput,
  ) {
    return this.tables.create(user.id, id, body.name);
  }

  @Get('tables/:id')
  async get(@Session() { user }: UserSession, @Id() id: string): Promise<TableWithViews> {
    const { table, role } = await this.tables.open({ userId: user.id }, id);
    return { ...table, role: role!, views: await this.views.list(id) };
  }

  @Patch('tables/:id')
  rename(
    @Session() { user }: UserSession,
    @Id() id: string,
    @Body({ schema: nameInput }) body: NameInput,
  ) {
    return this.tables.rename(user.id, id, body.name);
  }

  @Delete('tables/:id')
  @HttpCode(204)
  remove(@Session() { user }: UserSession, @Id() id: string) {
    return this.tables.remove(user.id, id);
  }

  @Post('tables/:id/fields')
  createField(
    @Session() { user }: UserSession,
    @Id() id: string,
    @Body({ schema: createFieldInput }) body: z.output<typeof createFieldInput>,
  ) {
    return this.tables.createField(user.id, id, body);
  }

  @Put('tables/:id/field-order')
  @HttpCode(204)
  reorderFields(
    @Session() { user }: UserSession,
    @Id() id: string,
    @Body({ schema: fieldOrderInput }) body: FieldOrderInput,
  ) {
    return this.tables.reorderFields(user.id, id, body.fieldIds);
  }

  @Patch('fields/:id')
  updateField(
    @Session() { user }: UserSession,
    @Id() id: string,
    @Body({ schema: updateFieldInput }) body: UpdateFieldInput,
  ) {
    return this.tables.updateField(user.id, id, body);
  }

  @Delete('fields/:id')
  @HttpCode(204)
  removeField(@Session() { user }: UserSession, @Id() id: string) {
    return this.tables.removeField(user.id, id);
  }

  @Get('tables/:id/records')
  @UseInterceptors(RecordQueue)
  listRecords(
    @Session() { user }: UserSession,
    @Id() id: string,
    @Query({ schema: listRecordsQuery }) query: ListRecordsQuery,
  ) {
    return this.records.list({ userId: user.id }, id, query);
  }

  /** Like listRecords, with search, filter and sort. They can be too long for a URL. */
  @Post('tables/:id/records/query')
  @UseInterceptors(RecordQueue)
  @HttpCode(200)
  queryRecords(
    @Session() { user }: UserSession,
    @Id() id: string,
    @Body({ schema: queryRecordsInput }) body: QueryRecordsInput,
  ) {
    return this.records.list({ userId: user.id }, id, body);
  }

  @Post('tables/:id/records')
  @UseInterceptors(RecordQueue)
  createRecords(
    @Session() { user }: UserSession,
    @Id() id: string,
    @Body({ schema: createRecordsInput }) body: CreateRecordsInput,
  ) {
    return this.records.create({ userId: user.id }, id, body);
  }

  @Patch('tables/:id/records')
  @UseInterceptors(RecordQueue)
  updateRecords(
    @Session() { user }: UserSession,
    @Id() id: string,
    @Body({ schema: updateRecordsInput }) body: UpdateRecordsInput,
  ) {
    return this.records.update({ userId: user.id }, id, body);
  }

  // POST, because some proxies drop the body of a DELETE request.
  @Post('tables/:id/records/delete')
  @UseInterceptors(RecordQueue)
  @HttpCode(204)
  removeRecords(
    @Session() { user }: UserSession,
    @Id() id: string,
    @Body({ schema: recordIdsInput }) body: RecordIdsInput,
  ) {
    return this.records.remove({ userId: user.id }, id, body.ids);
  }

  @Post('tables/:id/records/restore')
  @UseInterceptors(RecordQueue)
  @HttpCode(204)
  restoreRecords(
    @Session() { user }: UserSession,
    @Id() id: string,
    @Body({ schema: recordIdsInput }) body: RecordIdsInput,
  ) {
    return this.records.restore({ userId: user.id }, id, body.ids);
  }
}
