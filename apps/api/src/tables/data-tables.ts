import type { FieldType } from '@gridbase/shared';
import { Inject, Injectable } from '@nestjs/common';
import { Kysely, PostgresDialect, sql, type Compilable, type Generated } from 'kysely';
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
  /** One column per field, named after the field ID. */
  [fieldId: `fld_${string}`]: unknown;
}

export type DataDatabase = Record<`tbl_${string}`, DataRow>;

/**
 * Every Gridbase table is a real Postgres table: `data.<table ID>`, one column per field.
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
        .addColumn('deleted_at', 'timestamptz'),
    );
  }

  async addColumn(tx: Prisma.TransactionClient, tableId: string, fieldId: string, type: FieldType) {
    await execute(tx, this.db.schema.alterTable(tableId).addColumn(fieldId, columnTypes[type]));
  }

  async dropColumn(tx: Prisma.TransactionClient, tableId: string, fieldId: string) {
    await execute(tx, this.db.schema.alterTable(tableId).dropColumn(fieldId));
  }

  /** Empties the cells of a SELECT field that use a choice outside `keep`. */
  async clearChoices(
    tx: Prisma.TransactionClient,
    tableId: string,
    fieldId: string,
    keep: string[],
  ) {
    const table = sql.id(DATA_SCHEMA, tableId);
    const column = sql.id(fieldId);
    const query = sql`update ${table} set ${column} = null where ${column} <> all(${keep}::text[])`;
    await execute(tx, { compile: () => query.compile(this.db) });
  }

  /** Drops the records of all matching tables. Their metadata is left to the caller. */
  async dropAll(tx: Prisma.TransactionClient, where: Prisma.TableWhereInput) {
    const tables = await tx.table.findMany({ where, select: { id: true } });
    for (const { id } of tables) await execute(tx, this.db.schema.dropTable(id));
  }
}

async function execute(tx: Prisma.TransactionClient, query: Compilable) {
  const { sql: text, parameters } = query.compile();
  await tx.$executeRawUnsafe(text, ...parameters);
}
