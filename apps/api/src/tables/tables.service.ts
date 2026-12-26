import {
  MAX_FIELDS,
  type Choice,
  type createFieldInput,
  type Field,
  type TableDetail,
  type TableSummary,
  type UpdateFieldInput,
} from '@gridbase/shared';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { z } from 'zod';
import { newId } from '../common/id.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { DataTables } from './data-tables.js';
import { fieldSelect, toField } from './field-values.js';

const memberOf = (userId: string) => ({ workspace: { members: { some: { userId } } } });

/** Whose tables may be used: those a signed-in user can see, or those of an API key's base. */
export type Scope = { userId: string } | { baseId: string };

/** As in WorkspacesService, anything the user may not see is reported as "not found". */
@Injectable()
export class TablesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly dataTables: DataTables,
  ) {}

  async get(scope: Scope, tableId: string): Promise<TableDetail> {
    const table = await this.prisma.table.findFirst({
      where: {
        id: tableId,
        base: 'userId' in scope ? memberOf(scope.userId) : { id: scope.baseId },
      },
      select: {
        id: true,
        name: true,
        baseId: true,
        fields: { select: fieldSelect, orderBy: { position: 'asc' } },
      },
    });
    if (!table) throw new NotFoundException('Table not found');
    return { ...table, fields: table.fields.map(toField) };
  }

  async create(userId: string, baseId: string, name: string): Promise<TableSummary> {
    const base = await this.prisma.base.findFirst({
      where: { id: baseId, ...memberOf(userId) },
      select: { id: true },
    });
    if (!base) throw new NotFoundException('Base not found');

    return this.dataTables.transaction(async (tx) => {
      // The base may have been deleted since the check above.
      const locked = await tx.$queryRaw<unknown[]>`
        SELECT id FROM base WHERE id = ${baseId} FOR KEY SHARE`;
      if (locked.length === 0) throw new NotFoundException('Base not found');
      const table = await tx.table.create({
        data: { id: newId('tbl'), baseId, name },
        select: { id: true, name: true },
      });
      await this.dataTables.create(tx, table.id);
      await this.insertField(tx, table.id, { name: 'Name', type: 'TEXT', choices: [] }, 0);
      return table;
    });
  }

  async rename(userId: string, tableId: string, name: string): Promise<TableSummary> {
    await this.get({ userId }, tableId);
    return this.prisma.table.update({
      where: { id: tableId },
      data: { name },
      select: { id: true, name: true },
    });
  }

  async remove(userId: string, tableId: string): Promise<void> {
    await this.get({ userId }, tableId);
    await this.dataTables.transaction(async (tx) => {
      await lockTable(tx, tableId);
      await this.dataTables.dropAll(tx, { id: tableId });
      await tx.table.delete({ where: { id: tableId } });
    });
  }

  async createField(
    userId: string,
    tableId: string,
    input: z.output<typeof createFieldInput>,
  ): Promise<Field> {
    await this.get({ userId }, tableId);
    return this.dataTables.transaction(async (tx) => {
      await lockTable(tx, tableId);
      const fields = await tx.field.findMany({
        where: { tableId },
        select: { id: true, name: true, position: true },
      });
      if (fields.length >= MAX_FIELDS) {
        throw new BadRequestException(`A table can have up to ${MAX_FIELDS} fields`);
      }
      requireUniqueName(fields, input.name);
      const position = Math.max(-1, ...fields.map((field) => field.position)) + 1;
      return this.insertField(tx, tableId, input, position);
    });
  }

  async updateField(userId: string, fieldId: string, input: UpdateFieldInput): Promise<Field> {
    const tableId = await this.tableOfField(userId, fieldId);
    return this.dataTables.transaction(async (tx) => {
      await lockTable(tx, tableId);
      const rows = await tx.field.findMany({ where: { tableId }, select: fieldSelect });
      const fields = rows.map(toField);
      const field = fields.find(({ id }) => id === fieldId);
      if (!field) throw new NotFoundException('Field not found');
      if (input.name !== undefined) requireUniqueName(fields, input.name, fieldId);

      let choices: Choice[] | undefined;
      if (input.choices) {
        choices = mergeChoices(field, input.choices);
        const kept = choices.map(({ id }) => id);
        if (field.choices.some(({ id }) => !kept.includes(id))) {
          await this.dataTables.clearChoices(tx, tableId, fieldId, kept);
        }
      }
      const updated = await tx.field.update({
        where: { id: fieldId },
        data: { name: input.name, width: input.width, choices: choices && toJson(choices) },
        select: fieldSelect,
      });
      return toField(updated);
    });
  }

  async reorderFields(userId: string, tableId: string, fieldIds: string[]): Promise<void> {
    await this.get({ userId }, tableId);
    await this.dataTables.transaction(async (tx) => {
      await lockTable(tx, tableId);
      const fields = await tx.field.findMany({ where: { tableId }, select: { id: true } });
      const given = new Set(fieldIds);
      if (fieldIds.length !== fields.length || fields.some(({ id }) => !given.has(id))) {
        throw new ConflictException('The fields of this table have changed. Load it again.');
      }
      await tx.$executeRaw`
        UPDATE field SET position = new.position - 1
        FROM unnest(${fieldIds}::text[]) WITH ORDINALITY AS new(id, position)
        WHERE field.id = new.id`;
    });
  }

  async removeField(userId: string, fieldId: string): Promise<void> {
    const tableId = await this.tableOfField(userId, fieldId);
    await this.dataTables.transaction(async (tx) => {
      await lockTable(tx, tableId);
      const { count } = await tx.field.deleteMany({ where: { id: fieldId } });
      if (count === 0) throw new NotFoundException('Field not found');
      await this.dataTables.dropColumn(tx, tableId, fieldId);
    });
  }

  private async insertField(
    tx: Prisma.TransactionClient,
    tableId: string,
    { name, type, choices }: z.output<typeof createFieldInput>,
    position: number,
  ): Promise<Field> {
    const id = newId('fld');
    const withIds = choices.map((choice) => ({ id: newId('opt'), name: choice.name }));
    const field = await tx.field.create({
      data: { id, tableId, name, type, position, choices: toJson(withIds) },
      select: fieldSelect,
    });
    await this.dataTables.addColumn(tx, tableId, id, type);
    return toField(field);
  }

  private async tableOfField(userId: string, fieldId: string): Promise<string> {
    const field = await this.prisma.field.findFirst({
      where: { id: fieldId, table: { base: memberOf(userId) } },
      select: { tableId: true },
    });
    if (!field) throw new NotFoundException('Field not found');
    return field.tableId;
  }
}

/** One change to a table at a time. Writing records takes a shared lock on the same row. */
async function lockTable(tx: Prisma.TransactionClient, tableId: string) {
  const rows = await tx.$queryRaw<unknown[]>`
    SELECT id FROM "table" WHERE id = ${tableId} FOR UPDATE`;
  if (rows.length === 0) throw new NotFoundException('Table not found');
}

function requireUniqueName(fields: { id: string; name: string }[], name: string, ownId?: string) {
  const taken = fields.some(
    (field) => field.id !== ownId && field.name.toLowerCase() === name.toLowerCase(),
  );
  if (taken) throw new ConflictException(`This table already has a field named "${name}"`);
}

function mergeChoices(field: Field, input: NonNullable<UpdateFieldInput['choices']>): Choice[] {
  if (field.type !== 'SELECT') throw new BadRequestException('Only a SELECT field has choices');
  const known = new Set(field.choices.map(({ id }) => id));
  const kept = input.flatMap(({ id }) => id ?? []);
  if (kept.some((id) => !known.has(id)) || new Set(kept).size !== kept.length) {
    throw new BadRequestException('Unknown or repeated choice ID');
  }
  return input.map(({ id, name }) => ({ id: id ?? newId('opt'), name }));
}

const toJson = (choices: Choice[]) => choices as unknown as Prisma.InputJsonArray;
