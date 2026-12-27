import {
  can,
  MAX_FIELDS,
  TRASH_RECORDS_PER_TABLE,
  uniqueName,
  WORKSPACE_ROLES,
  type BaseTrash,
  type FieldOptions,
  type Reference,
  type TrashedBase,
  type TrashedRecord,
  type TrashItemInput,
} from '@gridbase/shared';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { sql, type RawBuilder } from 'kysely';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { DATA_SCHEMA, DataTables } from '../tables/data-tables.js';
import { asTable, RecordsService, reportFailedRead } from '../tables/records.service.js';
import { TablesService, type OpenTable } from '../tables/tables.service.js';
import { basesOf, requireBase, roleOf, tablesOf } from '../workspaces/roles.js';

const BUILDERS = WORKSPACE_ROLES.filter((role) => can(role, 'build'));
/** Long enough to recognise a record by its first field. */
const NAME_LENGTH = 200;
/** How many records are removed at once. */
export const REMOVED_AT_ONCE = 1000;

/** What is in the trash, or only what was deleted before a date. */
const deleted = (before?: Date) => ({ deletedAt: before ? { lt: before } : { not: null } });
const summary = { id: true, name: true, deletedAt: true, deletedBy: true } as const;
const latestFirst = [{ deletedAt: 'desc' as const }, { id: 'asc' as const }];

/**
 * Everything that was deleted stays where it was, only marked. This shows it to those who could
 * delete it, brings it back, and removes it for good.
 */
@Injectable()
export class TrashService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly dataTables: DataTables,
    private readonly tables: TablesService,
    private readonly records: RecordsService,
  ) {}

  /** The deleted bases of all workspaces in which the person can build. */
  async listBases(userId: string): Promise<TrashedBase[]> {
    const members = { some: { userId, role: { in: BUILDERS } } };
    const bases = await this.prisma.base.findMany({
      where: { ...deleted(), workspace: { members } },
      select: { ...summary, workspace: { select: { name: true } } },
      orderBy: latestFirst,
    });
    const shown = await this.withNames(bases);
    return shown.map(({ workspace, ...base }) => ({ ...base, workspace: workspace.name }));
  }

  /** Records for everyone who can edit them. Tables and fields only for those who can build. */
  async list(userId: string, baseId: string): Promise<BaseTrash> {
    const { role } = await requireBase(this.prisma, userId, baseId, 'edit');
    const canBuild = can(role, 'build');
    const [tables, fields] = await Promise.all([
      canBuild ? this.listTables(baseId) : [],
      canBuild ? this.listFields(baseId) : [],
    ]);
    const records: TrashedRecord[] = [];
    // One after the other, to leave connections to the database for others.
    for await (const table of this.tables.openAll(baseId)) {
      records.push(...(await this.listRecords(table)));
    }
    return { tables, fields, records };
  }

  /** Puts something back where it was. */
  async restore(userId: string, item: TrashItemInput): Promise<void> {
    if (item.kind === 'record') {
      // Automations and the history take note of it there.
      return this.records.restore({ userId }, item.tableId, [item.id]);
    }
    await this.requireBuilder(userId, item);
    if (item.kind === 'field') return this.restoreField(item.id);
    const where = { id: item.id, ...deleted() };
    const data = { deletedAt: null, deletedBy: null };
    const { count } =
      item.kind === 'base'
        ? await this.prisma.base.updateMany({ where, data })
        : await this.prisma.table.updateMany({ where, data });
    if (count === 0) throw notFound(item);
  }

  /** Removes something for good before its time. */
  async remove(userId: string, item: TrashItemInput): Promise<void> {
    if (item.kind === 'record') await this.tables.get({ userId }, item.tableId, 'edit');
    else await this.requireBuilder(userId, item);
    if (!(await this.removeItem(item))) throw notFound(item);
  }

  /** The `remove…` methods do not check who asks. They return whether there was anything left. */
  private async removeItem(item: TrashItemInput): Promise<boolean> {
    switch (item.kind) {
      case 'base':
        return this.removeBase(item.id);
      case 'table':
        return this.removeTable(item.id);
      case 'field':
        return this.removeField(item.id);
      case 'record': {
        const one = sql`id = ${item.id} and deleted_at is not null`;
        return (await this.removeRecords(item.tableId, one)) > 0;
      }
    }
  }

  removeBase(id: string, before?: Date): Promise<boolean> {
    return this.dataTables.transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM base WHERE id = ${id} FOR UPDATE`;
      const base = await tx.base.findFirst({ where: { id, ...deleted(before) } });
      if (!base) return false;
      await this.dataTables.dropAll(tx, { baseId: id });
      await tx.base.delete({ where: { id } });
      return true;
    });
  }

  removeTable(id: string, before?: Date): Promise<boolean> {
    return this.dataTables.transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "table" WHERE id = ${id} FOR UPDATE`;
      const table = await tx.table.findFirst({ where: { id, ...deleted(before) } });
      if (!table) return false;
      await this.dataTables.dropAll(tx, { id });
      await tx.table.delete({ where: { id } });
      return true;
    });
  }

  removeField(id: string, before?: Date): Promise<boolean> {
    return this.dataTables.transaction(async (tx) => {
      const sides = await lockSides(tx, id, before);
      const [field] = sides;
      if (!field) return false;
      // Both sides of a link share their values.
      await this.dataTables.dropField(tx, { ...field, options: field.options as FieldOptions });
      await tx.field.deleteMany({ where: { id: { in: sides.map((side) => side.id) } } });
      return true;
    });
  }

  /** Those of a table that were deleted before a date, up to a number. Returns how many. */
  removeOldRecords(tableId: string, before: Date): Promise<number> {
    // Skips records that are being restored right now.
    return this.removeRecords(
      tableId,
      sql`id in (
        select id from ${sql.id(DATA_SCHEMA, tableId)} where deleted_at < ${before}
        limit ${REMOVED_AT_ONCE} for update skip locked
      )`,
    );
  }

  /** Links to a record go with it, and its files follow once the file cleaner misses them. */
  private async removeRecords(tableId: string, which: RawBuilder<unknown>): Promise<number> {
    const { rows } = await sql<{ count: number }>`
      with gone as (
        delete from ${sql.id(DATA_SCHEMA, tableId)} where ${which} returning id
      ), comments as (
        delete from public.comment
        where "tableId" = ${tableId} and "recordId" in (select id from gone)
      ), changes as (
        delete from public.record_change
        where "tableId" = ${tableId} and "recordId" in (select id from gone)
      )
      select count(*)::int as count from gone`.execute(this.dataTables.db);
    return rows[0]!.count;
  }

  /** It becomes the last field of its table, and a LINK brings back its other side. */
  private async restoreField(id: string): Promise<void> {
    await this.dataTables.transaction(async (tx) => {
      const sides = await lockSides(tx, id);
      if (sides.length === 0) throw notFound({ kind: 'field' });
      const gone = sides.find(({ table }) => table.deletedAt)?.table;
      if (gone) {
        throw new BadRequestException(
          `Restore the table "${gone.name}" first, because this field links to it`,
        );
      }
      for (const { id, name, tableId } of sides) {
        const others = await tx.field.findMany({
          where: { tableId, deletedAt: null },
          select: { name: true, position: true },
        });
        if (others.length >= MAX_FIELDS) {
          throw new BadRequestException(`A table can have up to ${MAX_FIELDS} fields`);
        }
        const names = others.map((other) => other.name);
        const position = Math.max(-1, ...others.map((other) => other.position)) + 1;
        await tx.field.update({
          where: { id },
          data: { name: uniqueName(name, names), position, deletedAt: null, deletedBy: null },
        });
      }
    });
  }

  private async listTables(baseId: string) {
    return this.withNames(
      await this.prisma.table.findMany({
        where: { baseId, ...deleted() },
        select: summary,
        orderBy: latestFirst,
      }),
    );
  }

  /** Those of deleted tables come back with their table. */
  private async listFields(baseId: string) {
    const fields = await this.prisma.field.findMany({
      where: { ...deleted(), table: { baseId, deletedAt: null } },
      select: { ...summary, tableId: true, table: { select: { name: true } } },
      orderBy: latestFirst,
    });
    const shown = await this.withNames(fields);
    return shown.map(({ table, ...field }) => ({ ...field, table: table.name }));
  }

  private async listRecords({
    table,
    sql: cells,
  }: Omit<OpenTable, 'role'>): Promise<TrashedRecord[]> {
    const tableId = table.id;
    const [first] = table.fields;
    const name = first ? sql`left(${cells.text(first)}, ${sql.lit(NAME_LENGTH)})` : sql`null`;
    const rows = await this.dataTables.db
      .selectFrom(asTable(tableId))
      .select([
        'id',
        'deleted_at',
        sql<string | null>`${name}`.as('name'),
        sql<string | null>`(select name from data.actor where actor.id = deleted_by)`.as('by'),
      ])
      .where('deleted_at', 'is not', null)
      .orderBy('deleted_at', 'desc')
      .orderBy('seq')
      .limit(TRASH_RECORDS_PER_TABLE)
      .execute()
      .catch(reportFailedRead);
    return rows.map((row) => ({
      id: row.id,
      name: row.name ?? '',
      deletedAt: row.deleted_at!.toISOString(),
      deletedBy: row.by,
      tableId,
      table: table.name,
    }));
  }

  /** Says who deleted something by name: a person, an API key or a form. */
  private async withNames<T extends { deletedAt: Date | null; deletedBy: string | null }>(
    items: T[],
  ) {
    const ids = items.flatMap(({ deletedBy }) => deletedBy ?? []);
    const { rows } = await sql<Reference>`
      select id, name from data.actor where id = any(${ids}::text[])`.execute(this.dataTables.db);
    const names = new Map(rows.map(({ id, name }) => [id, name]));
    return items.map((item) => ({
      ...item,
      deletedAt: item.deletedAt!.toISOString(),
      deletedBy: names.get(item.deletedBy ?? '') ?? null,
    }));
  }

  /** What someone cannot see is reported as "not found", and so is what is not in the trash. */
  private async requireBuilder(
    userId: string,
    { kind, id }: Exclude<TrashItemInput, { kind: 'record' }>,
  ) {
    const where = { id, ...deleted() };
    const base = { select: { workspaceId: true } } as const;
    let workspaceId: string | undefined;
    if (kind === 'base') {
      const members = { some: { userId } };
      const found = await this.prisma.base.findFirst({
        where: { ...where, workspace: { members } },
        ...base,
      });
      workspaceId = found?.workspaceId;
    } else if (kind === 'table') {
      const found = await this.prisma.table.findFirst({
        where: { ...where, base: basesOf(userId) },
        select: { base },
      });
      workspaceId = found?.base.workspaceId;
    } else {
      const found = await this.prisma.field.findFirst({
        where: { ...where, table: tablesOf(userId) },
        select: { table: { select: { base } } },
      });
      workspaceId = found?.table.base.workspaceId;
    }
    if (!workspaceId) throw notFound({ kind });
    await roleOf(this.prisma, userId, workspaceId, 'build');
  }
}

const notFound = ({ kind }: Pick<TrashItemInput, 'kind'>) =>
  new NotFoundException(`This ${kind} is not in the trash`);

/**
 * Finds a deleted field, and for a LINK the field on the other side, which always comes and goes
 * with it. Their tables cannot change until the transaction ends.
 */
async function lockSides(tx: Prisma.TransactionClient, id: string, before?: Date) {
  const where = { id, ...deleted(before) };
  const found = await tx.field.findFirst({ where, select: { options: true } });
  if (!found) return [];
  const { inverseId } = found.options as FieldOptions;
  const ids = inverseId ? [id, inverseId] : [id];
  // In ID order, so that two changes cannot block each other forever.
  await tx.$queryRaw`
    SELECT id FROM "table"
    WHERE id IN (SELECT "tableId" FROM field WHERE id = ANY(${ids}::text[]))
    ORDER BY id FOR UPDATE`;
  // Someone may have been faster.
  if ((await tx.field.count({ where })) === 0) return [];
  return tx.field.findMany({
    where: { id: { in: ids } },
    select: {
      id: true,
      name: true,
      type: true,
      options: true,
      tableId: true,
      table: { select: { name: true, deletedAt: true } },
    },
  });
}
