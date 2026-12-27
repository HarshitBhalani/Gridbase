import type {
  CellValue,
  CreateRecordsInput,
  Field,
  FieldType,
  QueryRecordsInput,
  RecordPage,
  TableRecord,
  UpdateRecordsInput,
} from '@gridbase/shared';
import {
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { sql, type Kysely, type Transaction } from 'kysely';
import { newId } from '../common/id.js';
import { DataTables, type DataDatabase } from './data-tables.js';
import { createValueParser, type ValueParser } from './field-values.js';
import { addHistory, changedCells } from './history.js';
import { lockLinks, saveLinks } from './links.js';
import { EventQueue, RecordEvents } from './record-events.js';
import { afterCursor, matching, readCursor, sortKeys, toCursor } from './record-query.js';
import { toColumns } from './stored-values.js';
import { loadTable, type TableSql } from './table-sql.js';
import { TablesService, type Scope } from './tables.service.js';

type Row = Record<string, unknown> & {
  id: string;
  seq: string;
  created_at: Date;
  updated_at: Date;
};

/** What a change to records works with. All of it is part of one transaction. */
interface Write {
  db: Transaction<DataDatabase>;
  table: TableSql;
  /** Who makes the change. */
  by: string | null;
  parse: ValueParser;
  /** Takes note of what happens, for automations. */
  events: EventQueue;
}

@Injectable()
export class RecordsService {
  constructor(
    private readonly tables: TablesService,
    private readonly dataTables: DataTables,
    private readonly events: RecordEvents,
  ) {}

  /** With all fields, or only with those that are asked for. */
  async list(
    scope: Scope,
    tableId: string,
    query: QueryRecordsInput,
    fieldIds?: string[],
  ): Promise<RecordPage> {
    const { sql: table } = await this.tables.open(scope, tableId);
    const fields = table.fields.filter(({ id }) => fieldIds?.includes(id) ?? true);
    const keys = sortKeys(table, query.sort);
    const position = query.cursor === undefined ? undefined : readCursor(keys, query.cursor);
    const matches = this.dataTables.db
      .selectFrom(asTable(tableId))
      .where('deleted_at', 'is', null)
      .where(matching(table, query));

    let page = matches
      .select(columns(table, fields, query.limit))
      .select(keys.map(({ expression }, index) => expression.as(`sort_${index}`)));
    if (position) page = page.where(afterCursor(keys, position));
    for (const { order } of keys) page = page.orderBy(order);

    const [found, count] = await Promise.all([
      // One extra row tells whether there is another page.
      page
        .orderBy('seq')
        .limit(query.limit + 1)
        .execute(),
      position
        ? undefined
        : matches.select(({ fn }) => fn.countAll<string>().as('total')).executeTakeFirstOrThrow(),
    ]).catch(reportFailedRead);

    const rows = found.slice(0, query.limit) as Row[];
    return {
      records: rows.map((row) => toRecord(row, fields)),
      nextCursor: found.length > query.limit ? toCursor(keys, rows.at(-1)!) : null,
      total: count ? Number(count.total) : null,
    };
  }

  async find(scope: Scope, tableId: string, id: string): Promise<TableRecord> {
    const [record] = await this.findAll(scope, tableId, [id]);
    if (!record) throw new NotFoundException(`Record not found: ${id}`);
    return record;
  }

  /** Those that still exist, in the order they were added. */
  async findAll(scope: Scope, tableId: string, ids: string[]): Promise<TableRecord[]> {
    const { sql: table } = await this.tables.open(scope, tableId);
    return readRecords(this.dataTables.db, table, ids).catch(reportFailedRead);
  }

  async create(
    scope: Scope,
    tableId: string,
    { records }: CreateRecordsInput,
  ): Promise<TableRecord[]> {
    return this.write(scope, tableId, async ({ db, table, by, parse, events }) => {
      const parsed = records.map(({ values }) => ({ id: newId('rec'), after: parse(values) }));
      const given = fieldsIn(table, parsed);
      await lockLinks(db, given);
      const stored = await toColumns(
        db,
        tableId,
        given,
        parsed.map(({ after }) => after),
      );
      await db
        .insertInto(asTable(tableId))
        .values(
          parsed.map(({ id }, index) => ({
            id,
            created_by: by,
            updated_by: by,
            ...stored[index],
          })),
        )
        .execute();
      await saveLinks(db, given, parsed);
      await events.add('created', parsed);
      return this.inOrder(db, table, parsed);
    });
  }

  /** Changes only the given cells. If one record is missing, none are changed. */
  async update(
    scope: Scope,
    tableId: string,
    { records }: UpdateRecordsInput,
  ): Promise<TableRecord[]> {
    return this.write(scope, tableId, async ({ db, table, by, parse, events }) => {
      const parsed = records.map(({ id, values }) => ({ id, after: parse(values) }));
      const given = fieldsIn(table, parsed);
      await lockLinks(db, given);
      // Nobody else can change these records from here on.
      const old = await readRecords(
        db,
        table,
        parsed.map(({ id }) => id),
        { fields: given, lock: true },
      );
      const before = new Map(old.map((record) => [record.id, record]));
      const missing = parsed.find(({ id }) => !before.has(id));
      if (missing) throw new NotFoundException(`Record not found: ${missing.id}`);

      const stored = await toColumns(
        db,
        tableId,
        given,
        parsed.map(({ after }) => after),
      );
      for (const [index, { id }] of parsed.entries()) {
        await db
          .updateTable(asTable(tableId))
          .set({ ...stored[index], updated_at: sql`now()`, updated_by: by })
          .where('id', '=', id)
          .execute();
      }
      await saveLinks(
        db,
        given,
        parsed.map((record) => ({ ...record, before: before.get(record.id)!.values })),
      );
      const updated = await this.inOrder(db, table, parsed);
      const changes = updated
        .map((record) => ({
          id: record.id,
          cells: changedCells(given, before.get(record.id)!, record),
        }))
        .filter(({ cells }) => cells.length > 0);
      await addHistory(db, tableId, by, 'changed', changes);
      await events.add(
        'changed',
        changes.map(({ id, cells }) => ({ id, fieldIds: cells.map(({ fieldId }) => fieldId) })),
      );
      return updated;
    });
  }

  /**
   * Moves records to the trash, where `restore` can bring them back for a while.
   * Records that are already gone are ignored, so a repeated request is harmless.
   */
  async remove(scope: Scope, tableId: string, ids: string[]): Promise<void> {
    await this.write(scope, tableId, async ({ db, by, events }) => {
      const found = await lockRecords(db, tableId, ids);
      if (found.length === 0) return;
      const deleted = await db
        .updateTable(asTable(tableId))
        .set({ deleted_at: sql`now()`, deleted_by: by })
        .where('id', 'in', found)
        .where('deleted_at', 'is', null)
        .returning('id')
        .execute();
      await addHistory(db, tableId, by, 'deleted', deleted);
      await events.add('deleted', deleted);
    });
  }

  /** Puts deleted records back in their old place. If one is gone for good, none are restored. */
  async restore(scope: Scope, tableId: string, ids: string[]): Promise<void> {
    await this.write(scope, tableId, async ({ db, by, events }) => {
      const found = await lockRecords(db, tableId, ids);
      if (found.length !== new Set(ids).size) {
        throw new NotFoundException('These records can no longer be restored');
      }
      const restored = await db
        .updateTable(asTable(tableId))
        .set({ deleted_at: null, deleted_by: null })
        .where('id', 'in', found)
        .where('deleted_at', 'is not', null)
        .returning('id')
        .execute();
      await addHistory(db, tableId, by, 'restored', restored);
      // For whoever was told that they are gone, they are new.
      await events.add('created', restored);
    });
  }

  private async write<T>(
    scope: Scope,
    tableId: string,
    run: (write: Write) => Promise<T>,
  ): Promise<T> {
    await this.tables.find(scope, tableId, 'edit');
    let events: EventQueue | undefined;
    const result = await this.dataTables.db.transaction().execute(async (db) => {
      // Fields cannot change until this write is done, so values are checked against what is
      // really there. Other writes are not blocked.
      const { rows: locked } = await sql`
        select id from public."table"
        where id = ${tableId} and "deletedAt" is null for share`.execute(db);
      if (locked.length === 0) throw new NotFoundException('Table not found');
      const table = await loadTable(db, tableId);
      events = new EventQueue(db, table);
      const by = 'userId' in scope ? scope.userId : (scope.by ?? null);
      return run({ db, table, by, parse: createValueParser(table.fields), events });
    });
    if (events?.used) this.events.announce();
    return result;
  }

  private async inOrder(db: Transaction<DataDatabase>, table: TableSql, records: { id: string }[]) {
    const found = await readRecords(
      db,
      table,
      records.map(({ id }) => id),
    );
    const byId = new Map(found.map((record) => [record.id, record]));
    return records.map(({ id }) => byId.get(id)!);
  }
}

/** Those that are used in at least one of the records. */
const fieldsIn = (table: TableSql, records: { after: Record<string, CellValue> }[]) =>
  table.fields.filter(({ id }) => records.some(({ after }) => after[id] !== undefined));

/** Records that are not in the trash, in the order they were added. */
async function readRecords(
  db: Kysely<DataDatabase>,
  table: TableSql,
  ids: string[],
  { fields = table.fields, lock = false } = {},
): Promise<TableRecord[]> {
  const query = db
    .selectFrom(asTable(table.tableId))
    .select(columns(table, fields, ids.length))
    .where('id', 'in', ids)
    .where('deleted_at', 'is', null);
  // Locks are always taken in ID order, so overlapping requests cannot block each other forever.
  const rows = await (lock ? query.orderBy('id').forNoKeyUpdate() : query.orderBy('seq')).execute();
  return (rows as Row[]).map((row) => toRecord(row, fields));
}

/** Also finds those in the trash. */
async function lockRecords(db: Transaction<DataDatabase>, tableId: string, ids: string[]) {
  const rows = await db
    .selectFrom(asTable(tableId))
    .select('id')
    .where('id', 'in', ids)
    .orderBy('id')
    .forNoKeyUpdate()
    .execute();
  return rows.map(({ id }) => id);
}

export const asTable = (tableId: string) => tableId as `tbl_${string}`;

/**
 * How many characters all formulas, buttons and lookups of a request may give together. What people
 * enter takes as much space in the database, but these can make a lot out of nothing.
 */
const MAX_COMPUTED = 10_000_000;
const GROWING = new Set<FieldType>(['FORMULA', 'BUTTON', 'LOOKUP']);

function columns(table: TableSql, fields: Field[], records: number) {
  const growing = fields.filter(({ type }) => GROWING.has(type)).length;
  const room = Math.floor(MAX_COMPUTED / (Math.max(records, 1) * Math.max(growing, 1)));
  return [
    'id' as const,
    'seq' as const,
    'created_at' as const,
    'updated_at' as const,
    ...fields.map((field) => table.cell(field, room).as(field.id)),
  ];
}

function toRecord(row: Row, fields: Field[]): TableRecord {
  return {
    id: row.id,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    values: Object.fromEntries(
      fields.map(({ id }) => [id, row[id] as TableRecord['values'][string]]),
    ),
  };
}

const UNDEFINED_TABLE = '42P01';
const UNDEFINED_COLUMN = '42703';
const QUERY_CANCELED = '57014';

/** Reads do not lock, so a field can be deleted between reading the fields and the records. */
export function reportFailedRead(error: unknown): never {
  const code = (error as { code?: string }).code;
  if (code === UNDEFINED_TABLE || code === UNDEFINED_COLUMN) {
    throw new ConflictException('The table was just changed. Load it again.');
  }
  if (code === QUERY_CANCELED) {
    throw new ServiceUnavailableException('This took too long. Try a simpler search or filter.');
  }
  throw error;
}
