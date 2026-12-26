import type {
  CreateRecordsInput,
  Field,
  ListRecordsQuery,
  RecordPage,
  TableRecord,
  UpdateRecordsInput,
} from '@gridbase/shared';
import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { sql, type Transaction } from 'kysely';
import { newId } from '../common/id.js';
import { DataTables, type DataDatabase } from './data-tables.js';
import { createValueParser, toField, type ValueParser } from './field-values.js';
import { TablesService } from './tables.service.js';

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
  ) {}

  async list(userId: string, tableId: string, query: ListRecordsQuery): Promise<RecordPage> {
    const { fields } = await this.tables.get(userId, tableId);
    let select = this.dataTables.db
      .selectFrom(asTable(tableId))
      .select(columns(fields))
      .orderBy('seq')
      // One extra row tells whether there is another page.
      .limit(query.limit + 1);
    if (query.cursor) select = select.where('seq', '>', query.cursor);

    const rows = (await select.execute().catch(reportChangedTable)) as Row[];
    const page = rows.slice(0, query.limit);
    return {
      records: page.map((row) => toRecord(row, fields)),
      nextCursor: rows.length > query.limit ? page.at(-1)!.seq : null,
    };
  }

  async create(
    userId: string,
    tableId: string,
    { records }: CreateRecordsInput,
  ): Promise<TableRecord[]> {
    return this.write(userId, tableId, async (db, fields, parse) => {
      const rows = await db
        .insertInto(asTable(tableId))
        .values(records.map(({ values }) => ({ id: newId('rec'), ...parse(values) })))
        .returning(columns(fields))
        .execute();
      return (rows as Row[]).map((row) => toRecord(row, fields));
    });
  }

  /** Changes only the given cells. If one record is missing, none are changed. */
  async update(
    userId: string,
    tableId: string,
    { records }: UpdateRecordsInput,
  ): Promise<TableRecord[]> {
    return this.write(userId, tableId, async (db, fields, parse) => {
      const parsed = records.map(({ id, values }) => ({ id, values: parse(values) }));
      const updated = new Map<string, TableRecord>();
      // Always in the same order, so two overlapping updates cannot block each other forever.
      for (const { id, values } of parsed.toSorted((a, b) => (a.id < b.id ? -1 : 1))) {
        const row = await db
          .updateTable(asTable(tableId))
          .set({ ...values, updated_at: sql`now()` })
          .where('id', '=', id)
          .returning(columns(fields))
          .executeTakeFirst();
        if (!row) throw new NotFoundException(`Record not found: ${id}`);
        updated.set(id, toRecord(row as Row, fields));
      }
      return records.map(({ id }) => updated.get(id)!);
    });
  }

  /** Records that are already gone are ignored, so a repeated request is harmless. */
  async remove(userId: string, tableId: string, ids: string[]): Promise<void> {
    await this.write(userId, tableId, (db) =>
      db.deleteFrom(asTable(tableId)).where('id', 'in', ids.toSorted()).execute(),
    );
  }

  private async write<T>(
    userId: string,
    tableId: string,
    run: (db: Transaction<DataDatabase>, fields: Field[], parse: ValueParser) => Promise<T>,
  ): Promise<T> {
    await this.tables.get(userId, tableId);
    return this.dataTables.db.transaction().execute(async (db) => {
      // Fields cannot change until this write is done, so values are checked against what is
      // really there. Other writes are not blocked.
      const { rows: locked } = await sql`
        select id from public."table" where id = ${tableId} for share`.execute(db);
      if (locked.length === 0) throw new NotFoundException('Table not found');
      const { rows } = await sql<Parameters<typeof toField>[0]>`
        select id, name, type, choices from public.field
        where "tableId" = ${tableId} order by position`.execute(db);
      const fields = rows.map(toField);
      return run(db, fields, createValueParser(fields));
    });
  }
}

const asTable = (tableId: string) => tableId as `tbl_${string}`;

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

/** Reads do not lock, so a field can be deleted between reading the fields and the records. */
function reportChangedTable(error: unknown): never {
  const code = (error as { code?: string }).code;
  if (code === UNDEFINED_TABLE || code === UNDEFINED_COLUMN) {
    throw new ConflictException('The table was just changed. Load it again.');
  }
  throw error;
}
