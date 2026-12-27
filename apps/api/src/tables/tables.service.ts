import {
  formulaFields,
  hasChoices,
  MAX_FIELDS,
  MAX_TABLES,
  optionsProblem,
  storeFormula,
  uniqueName,
  type Choice,
  type createFieldInput,
  type Field,
  type FieldOptions,
  type FieldOptionsInput,
  type Right,
  type TableDetail,
  type TableSummary,
  type UpdateFieldInput,
  type WorkspaceRole,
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
import { requireBase, requireRight, tablesOf } from '../workspaces/roles.js';
import { DataTables } from './data-tables.js';
import { fieldRows, loadTable, loadTables, TableSql } from './table-sql.js';

/** Whose tables may be used: those a signed-in user can see, or those of an API key's base. */
export type Scope =
  | { userId: string }
  | {
      baseId: string;
      /** Who makes a change: the ID of an API key or a form. */
      by?: string;
    };

export interface OpenTable {
  table: TableDetail;
  sql: TableSql;
  /** Undefined for API keys and forms, which belong to nobody. */
  role: WorkspaceRole | undefined;
}

type NewField = Pick<z.output<typeof createFieldInput>, 'name' | 'type' | 'choices'> & {
  options: FieldOptions;
};

/** As in WorkspacesService, anything the user may not see is reported as "not found". */
@Injectable()
export class TablesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly dataTables: DataTables,
  ) {}

  /** Fails if the table is out of reach, or if the role of the person lacks the right. */
  async find(scope: Scope, tableId: string, right: Right = 'read') {
    const userId = 'userId' in scope ? scope.userId : '';
    const found = await this.prisma.table.findFirst({
      where: {
        id: tableId,
        ...('userId' in scope
          ? tablesOf(userId)
          : { deletedAt: null, base: { id: scope.baseId, deletedAt: null } }),
      },
      select: {
        id: true,
        name: true,
        baseId: true,
        base: {
          select: {
            workspace: { select: { members: { where: { userId }, select: { role: true } } } },
          },
        },
      },
    });
    if (!found) throw new NotFoundException('Table not found');
    const { base, ...table } = found;
    const role = base.workspace.members[0]?.role;
    if ('userId' in scope) requireRight(role, right);
    return { table, role };
  }

  /** The table with its fields, and what is needed to read its records. */
  async open(scope: Scope, tableId: string, right?: Right): Promise<OpenTable> {
    const { table, role } = await this.find(scope, tableId, right);
    const sql = await loadTable(this.dataTables.db, tableId);
    return { table: { ...table, fields: sql.fields }, sql, role };
  }

  async get(scope: Scope, tableId: string, right?: Right): Promise<TableDetail> {
    return (await this.open(scope, tableId, right)).table;
  }

  /** All tables of a base, one after the other. For callers that have checked access to the base. */
  async *openAll(baseId: string): AsyncGenerator<Omit<OpenTable, 'role'>> {
    const tables = await this.prisma.table.findMany({
      where: { baseId, deletedAt: null },
      select: { id: true, name: true, baseId: true },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    const loaded = loadTables(
      this.dataTables.db,
      baseId,
      tables.map(({ id }) => id),
    );
    for (const table of tables) {
      const { value: sql } = await loaded.next();
      yield { table: { ...table, fields: sql!.fields }, sql: sql! };
    }
  }

  async create(userId: string, baseId: string, name: string): Promise<TableSummary> {
    await requireBase(this.prisma, userId, baseId, 'build');
    return this.dataTables.transaction(async (tx) => {
      // The base may have been deleted since the check above.
      const locked = await tx.$queryRaw<unknown[]>`
        SELECT id FROM base WHERE id = ${baseId} AND "deletedAt" IS NULL FOR KEY SHARE`;
      if (locked.length === 0) throw new NotFoundException('Base not found');
      if ((await tx.table.count({ where: { baseId, deletedAt: null } })) >= MAX_TABLES) {
        throw new BadRequestException(`A base can have up to ${MAX_TABLES} tables`);
      }
      const table = await tx.table.create({
        data: { id: newId('tbl'), baseId, name },
        select: { id: true, name: true },
      });
      await this.dataTables.create(tx, table.id);
      const first: NewField = { name: 'Name', type: 'TEXT', choices: [], options: {} };
      await this.insertField(tx, table.id, newId('fld'), first);
      return table;
    });
  }

  async rename(userId: string, tableId: string, name: string): Promise<TableSummary> {
    await this.find({ userId }, tableId, 'build');
    return this.prisma.table.update({
      where: { id: tableId },
      data: { name },
      select: { id: true, name: true },
    });
  }

  /** Moves a table to the trash, with everything that belongs to it. */
  async remove(userId: string, tableId: string): Promise<void> {
    await this.find({ userId }, tableId, 'build');
    await this.prisma.table.updateMany({
      where: { id: tableId, deletedAt: null },
      data: { deletedAt: new Date(), deletedBy: userId },
    });
  }

  async createField(
    userId: string,
    tableId: string,
    { inverseName, ...field }: z.output<typeof createFieldInput>,
  ): Promise<Field> {
    await this.find({ userId }, tableId, 'build');
    const id = newId('fld');
    return this.dataTables.transaction(async (tx) => {
      if (field.type === 'LINK') {
        await this.insertLink(tx, tableId, id, field, inverseName);
      } else {
        await lockTables(tx, [tableId]);
        const { fields } = await this.load(tx, tableId);
        const options = withIds(field.options, fields);
        await this.insertField(tx, tableId, id, { ...field, options });
      }
      return this.findWorking(tx, tableId, id);
    });
  }

  async updateField(userId: string, fieldId: string, input: UpdateFieldInput): Promise<Field> {
    const { tableId } = await this.findField(userId, fieldId);
    return this.dataTables.transaction(async (tx) => {
      await lockTables(tx, [tableId]);
      const { fields } = await this.load(tx, tableId);
      const field = fields.find(({ id }) => id === fieldId);
      if (!field) throw new NotFoundException('Field not found');
      if (input.name !== undefined) await requireFreeName(tx, tableId, input.name, fieldId);

      let choices: Choice[] | undefined;
      if (input.choices) {
        choices = mergeChoices(field, input.choices);
        const kept = choices.map(({ id }) => id);
        if (field.choices.some(({ id }) => !kept.includes(id))) {
          await this.dataTables.clearChoices(tx, { ...field, tableId }, kept);
        }
      }
      const options = input.options && mergeOptions(field, input.options, fields);
      await tx.field.update({
        where: { id: fieldId },
        data: {
          name: input.name,
          width: input.width,
          choices: choices && toJson(choices),
          options: options && toJson(options),
        },
      });
      if (options) return this.findWorking(tx, tableId, fieldId);
      const changed = await this.load(tx, tableId);
      return changed.fields.find(({ id }) => id === fieldId)!;
    });
  }

  async reorderFields(userId: string, tableId: string, fieldIds: string[]): Promise<void> {
    await this.find({ userId }, tableId, 'build');
    await this.dataTables.transaction(async (tx) => {
      await lockTables(tx, [tableId]);
      const { fields } = await this.load(tx, tableId);
      const given = new Set(fieldIds);
      if (fieldIds.length !== fields.length || fields.some(({ id }) => !given.has(id))) {
        throw new ConflictException('The fields of this table have changed. Load it again.');
      }
      // Fields that lead to a table in the trash are not shown. They come last.
      await tx.$executeRaw`
        UPDATE field SET position = coalesce(new.position, ${fieldIds.length} + field.position) - 1
        FROM field AS old
        LEFT JOIN unnest(${fieldIds}::text[]) WITH ORDINALITY AS new(id, position) USING (id)
        WHERE field.id = old.id AND field."tableId" = ${tableId} AND field."deletedAt" IS NULL`;
    });
  }

  /** Moves a field to the trash with its values. A LINK field goes together with its other side. */
  async removeField(userId: string, fieldId: string): Promise<void> {
    const { tableId, type, options } = await this.findField(userId, fieldId);
    const { tableId: otherId = tableId, inverseId } = options as FieldOptions;
    await this.dataTables.transaction(async (tx) => {
      await lockTables(tx, type === 'LINK' ? [tableId, otherId] : [tableId]);
      const { count } = await tx.field.updateMany({
        where: { id: { in: inverseId ? [fieldId, inverseId] : [fieldId] }, deletedAt: null },
        data: { deletedAt: new Date(), deletedBy: userId },
      });
      if (count === 0) throw new NotFoundException('Field not found');
    });
  }

  /** Adds a field to both tables, which show the same links from their own side. */
  private async insertLink(
    tx: Prisma.TransactionClient,
    tableId: string,
    id: string,
    field: NewField,
    inverseName: string | undefined,
  ) {
    const otherId = field.options.tableId!;
    const tables = await lockTables(tx, [tableId, otherId]);
    const [own, other] = [tableId, otherId].map((key) => tables.find((table) => table.id === key)!);
    if (own!.baseId !== other!.baseId) throw new NotFoundException('Table not found');

    const inverseId = newId('fld');
    const options = { ...field.options, inverseId };
    await this.insertField(tx, tableId, id, { ...field, options });
    const taken = await tx.field.findMany({
      where: { tableId: otherId, deletedAt: null },
      select: { name: true },
    });
    await this.insertField(tx, otherId, inverseId, {
      name:
        inverseName ??
        uniqueName(
          own!.name,
          taken.map(({ name }) => name),
        ),
      type: 'LINK',
      choices: [],
      options: { tableId, inverseId: id },
    });
    await this.dataTables.addField(tx, { id, tableId, type: 'LINK', options });
  }

  private async insertField(
    tx: Prisma.TransactionClient,
    tableId: string,
    id: string,
    { name, type, choices, options }: NewField,
  ) {
    const fields = await tx.field.findMany({
      where: { tableId, deletedAt: null },
      select: { position: true },
    });
    if (fields.length >= MAX_FIELDS) {
      throw new BadRequestException(`A table can have up to ${MAX_FIELDS} fields`);
    }
    await requireFreeName(tx, tableId, name);
    await tx.field.create({
      data: {
        id,
        tableId,
        name,
        type,
        position: Math.max(-1, ...fields.map((field) => field.position)) + 1,
        choices: toJson(choices.map((choice) => ({ id: newId('opt'), name: choice.name }))),
        options: toJson(options),
      },
    });
    // The links of both sides are kept in one place, which is made when both are there.
    if (type !== 'LINK') await this.dataTables.addField(tx, { id, tableId, type, options });
  }

  /** The field as it is now. Fails if it cannot work, which undoes the change. */
  private async findWorking(
    tx: Prisma.TransactionClient,
    tableId: string,
    fieldId: string,
  ): Promise<Field> {
    const { fields } = await this.load(tx, tableId);
    const field = fields.find(({ id }) => id === fieldId)!;
    if (field.result?.problem) throw new BadRequestException(field.result.problem);
    return field;
  }

  private async load(tx: Prisma.TransactionClient, tableId: string): Promise<TableSql> {
    return new TableSql(tableId, await this.dataTables.query(tx, fieldRows(tableId)));
  }

  private async findField(userId: string, fieldId: string) {
    const field = await this.prisma.field.findFirst({
      where: { id: fieldId, deletedAt: null, table: tablesOf(userId) },
      select: { tableId: true, type: true, options: true },
    });
    if (!field) throw new NotFoundException('Field not found');
    await this.find({ userId }, field.tableId, 'build');
    return field;
  }
}

/**
 * One change to a table at a time. Writing records takes a shared lock on the same row. Several
 * tables are locked in the order of their IDs, so that nobody waits for each other forever.
 */
async function lockTables(tx: Prisma.TransactionClient, tableIds: string[]) {
  const ids = [...new Set(tableIds)];
  const rows = await tx.$queryRaw<{ id: string; name: string; baseId: string }[]>`
    SELECT id, name, "baseId" FROM "table"
    WHERE id = ANY(${ids}::text[]) AND "deletedAt" IS NULL ORDER BY id FOR UPDATE`;
  if (rows.length < ids.length) throw new NotFoundException('Table not found');
  return rows;
}

async function requireFreeName(
  tx: Prisma.TransactionClient,
  tableId: string,
  name: string,
  ownId?: string,
) {
  const taken = await tx.field.findFirst({
    where: {
      tableId,
      deletedAt: null,
      id: { not: ownId },
      name: { equals: name.replaceAll(/[\\%_]/g, String.raw`\$&`), mode: 'insensitive' },
    },
    select: { type: true, options: true },
  });
  if (!taken) return;
  const { tableId: otherId } = taken.options as FieldOptions;
  const hidden =
    taken.type === 'LINK' &&
    (await tx.table.count({ where: { id: otherId, deletedAt: null } })) === 0;
  throw new ConflictException(
    hidden
      ? `A field named "${name}" is hidden, because it leads to a table in the trash`
      : `This table already has a field named "${name}"`,
  );
}

function mergeChoices(field: Field, input: NonNullable<UpdateFieldInput['choices']>): Choice[] {
  if (!hasChoices(field.type)) {
    throw new BadRequestException('Only a SELECT or MULTISELECT field has choices');
  }
  const known = new Set(field.choices.map(({ id }) => id));
  const kept = input.flatMap(({ id }) => id ?? []);
  if (kept.some((id) => !known.has(id)) || new Set(kept).size !== kept.length) {
    throw new BadRequestException('Unknown or repeated choice ID');
  }
  return input.map(({ id, name }) => ({ id: id ?? newId('opt'), name }));
}

function mergeOptions(field: Field, input: FieldOptionsInput, fields: Field[]): FieldOptions {
  const problem = optionsProblem(field.type, input);
  if (problem) throw new BadRequestException(problem);
  if (field.type !== 'LINK') return withIds(input, fields);
  if (input.tableId !== field.options.tableId) {
    throw new BadRequestException('The linked table cannot be changed. Add a new field instead.');
  }
  return { ...input, inverseId: field.options.inverseId };
}

/** Formulas name fields by their ID, so that these can be renamed. */
const withIds = (options: FieldOptionsInput, fields: Field[]): FieldOptions =>
  options.formula === undefined
    ? options
    : { ...options, formula: storeFormula(options.formula, formulaFields(fields)) };

const toJson = (value: Choice[] | FieldOptions) => value as unknown as Prisma.InputJsonValue;
