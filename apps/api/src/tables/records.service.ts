import type {
  CreateRecordsInput,
  Field,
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
import { sql, type Transaction } from 'kysely';
import { newId } from '../common/id.js';
import { attachFiles } from './attach-files.js';
import { DataTables, type DataDatabase } from './data-tables.js';
import { createValueParser, toField } from './field-values.js';
import { EventQueue, RecordEvents } from './record-events.js';
import { afterCursor, matching, readCursor, sortKeys, toCursor } from './record-query.js';
import { TablesService, type Scope } from './tables.service.js';

type Row = Record<string, unknown> & {
  id: string;
  seq: string;
  created_at: Date;
  updated_at: Date;
};

@Injectable()
export class RecordsService {
  constructor(
    private readonly tables: TablesService,
    private readonly dataTables: DataTables,
    private readonly events: RecordEvents,
  ) {}

  async list(scope: Scope, tableId: string, query: QueryRecordsInput): Promise<RecordPage> {
    const { fields } = await this.tables.get(scope, tableId);
    const keys = sortKeys(fields, query.sort);
    const position = query.cursor === undefined ? undefined : readCursor(keys, query.cursor);
    const matches = this.dataTables.db
      .selectFrom(asTable(tableId))
      .where('deleted_at', 'is', null)
      .where(matching(fields, query));

    let page = matches
      .select(columns(fields))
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
    const { fields } = await this.tables.get(scope, tableId);
    const row = await this.dataTables.db
      .selectFrom(asTable(tableId))
      .select(columns(fields))
      .where('id', '=', id)
      .where('deleted_at', 'is', null)
      .executeTakeFirst()
      .catch(reportFailedRead);
    if (!row) throw new NotFoundException(`Record not found: ${id}`);
    return toRecord(row as Row, fields);
  }

  /** Those that still exist, in the order they were added. */
  async findAll(scope: Scope, tableId: string, ids: string[]): Promise<TableRecord[]> {
    const { fields } = await this.tables.get(scope, tableId);
    const rows = await this.dataTables.db
      .selectFrom(asTable(tableId))
      .select(columns(fields))
      .where('id', 'in', ids)
      .where('deleted_at', 'is', null)
      .orderBy('seq')
      .execute()
      .catch(reportFailedRead);
    return (rows as Row[]).map((row) => toRecord(row, fields));
  }

  async create(
    scope: Scope,
    tableId: string,
    { records }: CreateRecordsInput,
  ): Promise<TableRecord[]> {
    return this.write(scope, tableId, async (db, fields, parse, events) => {
      const parsed = await parse(records);
      const rows = await db
        .insertInto(asTable(tableId))
        .values(parsed.map((values) => ({ id: newId('rec'), ...values })))
        .returning(columns(fields))
        .execute();
      await events.add('created', rows);
      return (rows as Row[]).map((row) => toRecord(row, fields));
    });
  }

  /** Changes only the given cells. If one record is missing, none are changed. */
  async update(
    scope: Scope,
    tableId: string,
    { records }: UpdateRecordsInput,
  ): Promise<TableRecord[]> {
    return this.write(scope, tableId, async (db, fields, parse, events) => {
      const values = await parse(records);
      const parsed = records.map(({ id }, index) => ({ id, values: values[index]! }));
      const before = (await events.isWatched('changed'))
        ? await lockedRecords(db, tableId, fields, records)
        : undefined;
      const updated = new Map<string, TableRecord>();
      // Always in the same order, so two overlapping updates cannot block each other forever.
      for (const { id, values } of parsed.toSorted((a, b) => (a.id < b.id ? -1 : 1))) {
        const row = await db
          .updateTable(asTable(tableId))
          .set({ ...values, updated_at: sql`now()` })
          .where('id', '=', id)
          .where('deleted_at', 'is', null)
          .returning(columns(fields))
          .executeTakeFirst();
        if (!row) throw new NotFoundException(`Record not found: ${id}`);
        updated.set(id, toRecord(row as Row, fields));
      }
      if (before) {
        const changes = records.map(({ id }) => ({
          id,
          fieldIds: changedFields(fields, before.get(id)!, updated.get(id)!),
        }));
        await events.add('changed', changes);
      }
      return records.map(({ id }) => updated.get(id)!);
    });
  }

  /**
   * Moves records to the trash, where `restore` can bring them back for a while.
   * Records that are already gone are ignored, so a repeated request is harmless.
   */
  async remove(scope: Scope, tableId: string, ids: string[]): Promise<void> {
    await this.write(scope, tableId, async (db, _fields, _parse, events) => {
      const found = await lockRecords(db, tableId, ids);
      if (found.length === 0) return;
      const deleted = await db
        .updateTable(asTable(tableId))
        .set({ deleted_at: sql`now()` })
        .where('id', 'in', found)
        .where('deleted_at', 'is', null)
        .returning('id')
        .execute();
      await events.add('deleted', deleted);
      await db
        .deleteFrom(asTable(tableId))
        .where('deleted_at', '<', sql<Date>`now() - ${TRASH_PERIOD}::interval`)
        .execute();
    });
  }

  /** Puts deleted records back in their old place. If one is gone for good, none are restored. */
  async restore(scope: Scope, tableId: string, ids: string[]): Promise<void> {
    await this.write(scope, tableId, async (db, _fields, _parse, events) => {
      const found = await lockRecords(db, tableId, ids);
      if (found.length !== new Set(ids).size) {
        throw new NotFoundException('These records can no longer be restored');
      }
      const restored = await db
        .updateTable(asTable(tableId))
        .set({ deleted_at: null })
        .where('id', 'in', found)
        .where('deleted_at', 'is not', null)
        .returning('id')
        .execute();
      // For whoever was told that they are gone, they are new.
      await events.add('created', restored);
    });
  }

  private async write<T>(
    scope: Scope,
    tableId: string,
    run: (
      db: Transaction<DataDatabase>,
      fields: Field[],
      /** Checks the values and turns them into what is stored. */
      parse: (records: { values: Record<string, unknown> }[]) => Promise<Record<string, unknown>[]>,
      /** Takes note of what happens, for automations. */
      events: EventQueue,
    ) => Promise<T>,
  ): Promise<T> {
    await this.tables.get(scope, tableId);
    let events: EventQueue | undefined;
    const result = await this.dataTables.db.transaction().execute(async (db) => {
      // Fields cannot change until this write is done, so values are checked against what is
      // really there. Other writes are not blocked.
      const { rows: locked } = await sql`
        select id from public."table" where id = ${tableId} for share`.execute(db);
      if (locked.length === 0) throw new NotFoundException('Table not found');
      const { rows } = await sql<Parameters<typeof toField>[0]>`
        select id, name, type, width, choices from public.field
        where "tableId" = ${tableId} order by position`.execute(db);
      const fields = rows.map(toField);
      const parse = createValueParser(fields);
      events = new EventQueue(db, tableId, fields);
      const parseAll = (records: { values: Record<string, unknown> }[]) =>
        attachFiles(
          db,
          tableId,
          fields,
          records.map(({ values }) => parse(values)),
        );
      return run(db, fields, parseAll, events);
    });
    if (events?.used) this.events.announce();
    return result;
  }
}

const TRASH_PERIOD = '7 days';

/** Locks in ID order, like `update` does, so overlapping requests cannot block each other. */
async function lockRecords(db: Transaction<DataDatabase>, tableId: string, ids: string[]) {
  const rows = await db
    .selectFrom(asTable(tableId))
    .select('id')
    .where('id', 'in', ids)
    .orderBy('id')
    .forUpdate()
    .execute();
  return rows.map(({ id }) => id);
}

/** The records as they are before a change, which nobody else can change meanwhile. */
async function lockedRecords(
  db: Transaction<DataDatabase>,
  tableId: string,
  fields: Field[],
  records: { id: string }[],
): Promise<Map<string, TableRecord>> {
  const ids = records.map(({ id }) => id);
  const rows = await db
    .selectFrom(asTable(tableId))
    .select(columns(fields))
    .where('id', 'in', ids)
    .orderBy('id')
    .forUpdate()
    .execute();
  return new Map((rows as Row[]).map((row) => [row.id, toRecord(row, fields)]));
}

const changedFields = (fields: Field[], before: TableRecord, after: TableRecord) =>
  fields
    .map(({ id }) => id)
    .filter((id) => JSON.stringify(before.values[id]) !== JSON.stringify(after.values[id]));

export const asTable = (tableId: string) => tableId as `tbl_${string}`;

/** Dates are read as text: the driver would turn them into a moment in the server's time zone. */
function columns(fields: Field[]) {
  return [
    'id' as const,
    'seq' as const,
    'created_at' as const,
    'updated_at' as const,
    ...fields.map(({ id, type }) =>
      type === 'DATE'
        ? sql<string | null>`to_char(${sql.ref(id)}, 'YYYY-MM-DD')`.as(id)
        : sql<unknown>`${sql.ref(id)}`.as(id),
    ),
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
