import {
  idParam,
  type CreateRecordsInput,
  type Field,
  type UpdateRecordsInput,
} from '@gridbase/shared';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiDefaultResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { AllowAnonymous } from '@thallesp/nestjs-better-auth';
import { PrismaService } from '../database/prisma.service.js';
import { RecordsService } from '../tables/records.service.js';
import { fieldSelect, toField } from '../tables/field-values.js';
import { TablesService } from '../tables/tables.service.js';
import { ApiKeyGuard, ConcurrencyInterceptor, ReadAccess } from './api-key.guard.js';
import { FieldNames } from './field-names.js';
import {
  answers,
  createBody,
  deleteBody,
  keysQuery,
  listQuery,
  queryBody,
  updateBody,
  type DeleteBody,
  type KeysQuery,
  type ListQuery,
  type PublicBase,
  type PublicTable,
  type QueryBody,
} from './schemas.js';

const BaseId = () => Param('baseId', { schema: idParam });
const TableId = () => Param('tableId', { schema: idParam });

/** The guard has already made sure that the key belongs to `baseId`. */
@ApiTags('Bases and records')
@ApiBearerAuth()
@ApiDefaultResponse({ description: 'Any error', standardSchema: answers.error })
// No login: the guard checks the API key instead.
@AllowAnonymous()
@UseGuards(ApiKeyGuard)
@UseInterceptors(ConcurrencyInterceptor)
@Controller('v1/bases/:baseId')
export class PublicApiController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tables: TablesService,
    private readonly records: RecordsService,
  ) {}

  @Get()
  @ReadAccess(true)
  @ApiOperation({ summary: 'Get the base with all its tables and fields' })
  @ApiOkResponse({ standardSchema: answers.base })
  async getBase(@BaseId() baseId: string): Promise<PublicBase> {
    const { tables, ...base } = await this.prisma.base.findUniqueOrThrow({
      where: { id: baseId },
      select: {
        id: true,
        name: true,
        tables: {
          select: {
            id: true,
            name: true,
            fields: { select: fieldSelect, orderBy: { position: 'asc' } },
          },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        },
      },
    });
    return {
      ...base,
      tables: tables.map((table) => toTable({ ...table, fields: table.fields.map(toField) })),
    };
  }

  @Get('tables/:tableId')
  @ReadAccess(true)
  @ApiOperation({ summary: 'Get a table and its fields' })
  @ApiOkResponse({ standardSchema: answers.table })
  async getTable(@BaseId() baseId: string, @TableId() tableId: string): Promise<PublicTable> {
    return toTable(await this.tables.get({ baseId }, tableId));
  }

  @Get('tables/:tableId/records')
  @ReadAccess(true)
  @ApiOperation({ summary: 'List records, in the order they were added' })
  @ApiOkResponse({ standardSchema: answers.page })
  listRecords(
    @BaseId() baseId: string,
    @TableId() tableId: string,
    @Query({ schema: listQuery }) { keys, ...query }: ListQuery,
  ) {
    return this.queryRecords(baseId, tableId, { keys }, query);
  }

  @Post('tables/:tableId/records/query')
  @HttpCode(200)
  @ReadAccess(true)
  @ApiOperation({ summary: 'Search, filter and sort records' })
  @ApiOkResponse({ standardSchema: answers.page })
  async queryRecords(
    @BaseId() baseId: string,
    @TableId() tableId: string,
    @Query({ schema: keysQuery }) { keys }: KeysQuery,
    @Body({ schema: queryBody }) { limit, cursor, ...view }: QueryBody,
  ) {
    const names = await this.names(baseId, tableId, keys);
    const query = { limit, cursor, ...names.toView(view) };
    const page = await this.records.list({ baseId }, tableId, query);
    return { ...page, records: page.records.map((record) => names.toRecord(record)) };
  }

  @Get('tables/:tableId/records/:recordId')
  @ReadAccess(true)
  @ApiOperation({ summary: 'Get one record' })
  @ApiOkResponse({ standardSchema: answers.record })
  async getRecord(
    @BaseId() baseId: string,
    @TableId() tableId: string,
    @Param('recordId', { schema: idParam }) recordId: string,
    @Query({ schema: keysQuery }) { keys }: KeysQuery,
  ) {
    const names = await this.names(baseId, tableId, keys);
    return names.toRecord(await this.records.find({ baseId }, tableId, recordId));
  }

  @Post('tables/:tableId/records')
  @ApiOperation({ summary: 'Create up to 50 records' })
  @ApiCreatedResponse({ standardSchema: answers.records })
  async createRecords(
    @BaseId() baseId: string,
    @TableId() tableId: string,
    @Query({ schema: keysQuery }) { keys }: KeysQuery,
    @Body({ schema: createBody }) body: CreateRecordsInput,
  ) {
    const names = await this.names(baseId, tableId, keys);
    const records = body.records.map(({ values }) => ({ values: names.toValues(values) }));
    const created = await this.records.create({ baseId }, tableId, { records });
    return created.map((record) => names.toRecord(record));
  }

  @Patch('tables/:tableId/records')
  @ApiOperation({
    summary: 'Change up to 50 records',
    description: 'Only the given cells change. If one record cannot be changed, none are.',
  })
  @ApiOkResponse({ standardSchema: answers.records })
  async updateRecords(
    @BaseId() baseId: string,
    @TableId() tableId: string,
    @Query({ schema: keysQuery }) { keys }: KeysQuery,
    @Body({ schema: updateBody }) body: UpdateRecordsInput,
  ) {
    const names = await this.names(baseId, tableId, keys);
    const records = body.records.map(({ id, values }) => ({ id, values: names.toValues(values) }));
    const updated = await this.records.update({ baseId }, tableId, { records });
    return updated.map((record) => names.toRecord(record));
  }

  // POST, because some proxies drop the body of a DELETE request.
  @Post('tables/:tableId/records/delete')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Delete up to 50 records',
    description: 'Records that are already gone are ignored.',
  })
  @ApiNoContentResponse({ description: 'Deleted' })
  deleteRecords(
    @BaseId() baseId: string,
    @TableId() tableId: string,
    @Body({ schema: deleteBody }) { ids }: DeleteBody,
  ) {
    return this.records.remove({ baseId }, tableId, ids);
  }

  private async names(baseId: string, tableId: string, keys: KeysQuery['keys']) {
    const { fields } = await this.tables.get({ baseId }, tableId);
    return new FieldNames(fields, keys);
  }
}

/** Leaves out what only matters to the web app, such as column widths. */
function toTable({ id, name, fields }: { id: string; name: string; fields: Field[] }): PublicTable {
  return {
    id,
    name,
    fields: fields.map((field) => ({
      id: field.id,
      name: field.name,
      type: field.type,
      choices: field.choices,
    })),
  };
}
