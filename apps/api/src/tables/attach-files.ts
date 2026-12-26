import type { Attachment, CellValue, Field } from '@gridbase/shared';
import { BadRequestException } from '@nestjs/common';
import { sql, type Transaction } from 'kysely';
import type { DataDatabase } from './data-tables.js';

/**
 * Turns cells with file IDs into what is stored: a JSON list with the name, type and size of each
 * file. Only files of the same table are accepted, so nobody can reach the files of others.
 */
export async function attachFiles(
  db: Transaction<DataDatabase>,
  tableId: string,
  fields: Field[],
  records: Record<string, CellValue>[],
): Promise<Record<string, unknown>[]> {
  const columns = fields.filter(({ type }) => type === 'FILES').map(({ id }) => id);
  const filesOf = (values: Record<string, CellValue>, column: string) =>
    (values[column] ?? []) as Attachment[];
  const ids = new Set(
    records
      .flatMap((values) => columns.flatMap((column) => filesOf(values, column)))
      .map(({ id }) => id),
  );
  if (ids.size === 0) return records;

  // Files that are in use are not deleted. Locked in ID order, so that overlapping requests cannot
  // block each other forever.
  const { rows } = await sql<Attachment>`
    update public.file set "unusedSince" = null
    where id in (
      select id from public.file where "tableId" = ${tableId} and id = any(${[...ids]}::text[])
      order by id for update
    )
    returning id, name, type, size`.execute(db);
  const known = new Map(rows.map((file) => [file.id, file]));
  const missing = [...ids].find((id) => !known.has(id));
  if (missing) throw new BadRequestException(`File not found: ${missing}`);

  return records.map((values) => {
    const stored: Record<string, unknown> = { ...values };
    for (const column of columns) {
      const files = filesOf(values, column);
      // As text: the driver would turn a list into a Postgres array.
      if (files.length > 0) stored[column] = JSON.stringify(files.map(({ id }) => known.get(id)));
    }
    return stored;
  });
}
