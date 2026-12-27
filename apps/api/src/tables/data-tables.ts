import type { Field, FieldOptions } from '@gridbase/shared';
import { Inject, Injectable } from '@nestjs/common';
import {
  Kysely,
  PostgresDialect,
  sql,
  type Compilable,
  type Generated,
  type RawBuilder,
} from 'kysely';
import type { Pool } from 'pg';
import { PG_POOL } from '../database/pg-pool.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { columnTypes } from './field-values.js';

export const DATA_SCHEMA = 'data';

interface DataRow {
  id: string;
  /** Insertion order. */
  seq: Generated<string>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
  /** Set while the record is in the trash. */
  deleted_at: Date | null;
  /** The ID of a person, an API key or a form. Null for records that are older than this column. */
  created_by: string | null;
  updated_by: string | null;
  deleted_by: string | null;
  /** One column per field that is filled in, named after the field ID. */
  [fieldId: `fld_${string}`]: unknown;
}

export type DataDatabase = Record<`tbl_${string}`, DataRow>;

type StoredField = Pick<Field, 'id' | 'type' | 'options'> & { tableId: string };

/** Both sides of a pair of LINK fields read the same links, each from its own side. */
export function linkTable({ id, options }: { id: string; options: FieldOptions }) {
  const inverseId = options.inverseId!;
  return id < inverseId
    ? { name: id, own: 'a', other: 'b' }
    : { name: inverseId, own: 'b', other: 'a' };
}

/**
 * Every Gridbase table is a real Postgres table: `data.<table ID>`, one column per field. The links
 * of two LINK fields are in a table of their own, named after one of the two.
 * Identifiers are always IDs we generated and read back from our own metadata, never user input.
 */
@Injectable()
export class DataTables {
  readonly db: Kysely<DataDatabase>;

  constructor(
    @Inject(PG_POOL) pool: Pool,
    private readonly prisma: PrismaService,
  ) {
    this.db = new Kysely<DataDatabase>({
      dialect: new PostgresDialect({ pool }),
    }).withSchema(DATA_SCHEMA);
  }

  /** Changes metadata and data tables together: both happen or neither does. */
  transaction<T>(run: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(
      async (tx) => {
        // Changing a table waits for its readers, and everyone else then waits for the change.
        await tx.$executeRaw`SET LOCAL lock_timeout = '5s'`;
        return run(tx);
      },
      { timeout: 15_000 },
    );
  }

  async create(tx: Prisma.TransactionClient, tableId: string) {
    await execute(
      tx,
      this.db.schema
        .createTable(tableId)
        .addColumn('id', 'text', (column) => column.primaryKey())
        .addColumn('seq', 'bigint', (column) => column.generatedAlwaysAsIdentity().unique())
        .addColumn('created_at', 'timestamptz', (column) => column.notNull().defaultTo(sql`now()`))
        .addColumn('updated_at', 'timestamptz', (column) => column.notNull().defaultTo(sql`now()`))
        .addColumn('deleted_at', 'timestamptz')
        .addColumn('created_by', 'text')
        .addColumn('updated_by', 'text')
        .addColumn('deleted_by', 'text'),
    );
  }

  /** Makes room for the values of a new field. Computed ones need none. */
  async addField(tx: Prisma.TransactionClient, { id, tableId, type, options }: StoredField) {
    if (type === 'LINK') {
      const { name, own } = linkTable({ id, options });
      const [a, b] =
        own === 'a' ? [tableId, options.tableId!] : ([options.tableId!, tableId] as const);
      const side = (table: string) =>
        sql`text not null references ${sql.id(DATA_SCHEMA, table)} (id) on delete cascade`;
      const table = sql.id(DATA_SCHEMA, name);
      await this.run(
        tx,
        sql`create table ${table} (
          a ${side(a)}, b ${side(b)},
          seq bigint generated always as identity,
          primary key (a, b)
        )`,
      );
      await this.run(tx, sql`create index on ${table} (b)`);
      return;
    }
    const column = columnTypes[type];
    if (column) await execute(tx, this.db.schema.alterTable(tableId).addColumn(id, column));
  }

  /** Removes the values of a field for good. Its metadata is left to the caller. */
  async dropField(tx: Prisma.TransactionClient, { id, tableId, type, options }: StoredField) {
    if (type === 'LINK') {
      await this.dropLinks(tx, { id, options });
    } else if (columnTypes[type]) {
      await execute(tx, this.db.schema.alterTable(tableId).dropColumn(id));
    }
  }

  /** Empties the cells of a SELECT or MULTISELECT field from choices outside of `keep`. */
  async clearChoices(tx: Prisma.TransactionClient, field: StoredField, keep: string[]) {
    const table = sql.id(DATA_SCHEMA, field.tableId);
    const column = sql.id(field.id);
    await this.run(
      tx,
      field.type === 'MULTISELECT'
        ? sql`update ${table} set ${column} = nullif(array(
            select x.id from unnest(${column}) with ordinality as x(id, n)
            where x.id = any(${keep}::text[]) order by x.n
          ), '{}') where not ${column} <@ ${keep}::text[]`
        : sql`update ${table} set ${column} = null where ${column} <> all(${keep}::text[])`,
    );
  }

  /**
   * Drops the records of all matching tables for good, and all links to them. The metadata of these
   * tables is left to the caller, but LINK fields of other tables that lead to them are removed.
   */
  async dropAll(tx: Prisma.TransactionClient, where: Prisma.TableWhereInput) {
    const tables = await tx.table.findMany({ where, select: { id: true } });
    const links = await tx.field.findMany({
      where: { type: 'LINK', tableId: { in: tables.map(({ id }) => id) } },
      select: { id: true, options: true },
    });
    const pairs = links.map(({ id, options }) => ({ id, options: options as FieldOptions }));
    for (const pair of pairs) await this.dropLinks(tx, pair);
    await tx.field.deleteMany({
      where: { id: { in: pairs.map(({ options }) => options.inverseId!) } },
    });
    for (const { id } of tables) await execute(tx, this.db.schema.dropTable(id));
  }

  /** Runs a query with Prisma, as part of its transaction. */
  async query<T>(tx: Prisma.TransactionClient, query: RawBuilder<T>): Promise<T[]> {
    const { sql: text, parameters } = query.compile(this.db);
    return tx.$queryRawUnsafe<T[]>(text, ...parameters);
  }

  private async dropLinks(tx: Prisma.TransactionClient, field: Pick<Field, 'id' | 'options'>) {
    // The other side of a pair may have been dropped already.
    await this.run(tx, sql`drop table if exists ${sql.id(DATA_SCHEMA, linkTable(field).name)}`);
  }

  private run(tx: Prisma.TransactionClient, query: RawBuilder<unknown>) {
    return execute(tx, { compile: () => query.compile(this.db) });
  }
}

async function execute(tx: Prisma.TransactionClient, query: Compilable) {
  const { sql: text, parameters } = query.compile();
  await tx.$executeRawUnsafe(text, ...parameters);
}
