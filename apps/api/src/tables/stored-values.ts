import type { CellValue, Field, Reference } from '@gridbase/shared';
import { BadRequestException } from '@nestjs/common';
import { sql, type Transaction } from 'kysely';
import { attachFiles } from './attach-files.js';
import type { DataDatabase } from './data-tables.js';

type Values = Record<string, CellValue>;

/** Turns checked cells into the columns of a record. LINK cells have none, see `saveLinks`. */
export async function toColumns(
  db: Transaction<DataDatabase>,
  tableId: string,
  fields: Field[],
  records: Values[],
): Promise<Record<string, unknown>[]> {
  const people = fields.filter(({ type }) => type === 'USER').map(({ id }) => id);
  const links = fields.filter(({ type }) => type === 'LINK').map(({ id }) => id);
  const idIn = (values: Values, fieldId: string) => (values[fieldId] as Reference | null)?.id;
  await requirePeople(
    db,
    tableId,
    new Set(records.flatMap((values) => people.flatMap((id) => idIn(values, id) ?? []))),
  );
  const stored = await attachFiles(db, tableId, fields, records);
  return stored.map((values, index) => {
    const columns = { ...values };
    for (const id of links) delete columns[id];
    for (const id of people) if (columns[id]) columns[id] = idIn(records[index]!, id);
    return columns;
  });
}

/** Only people of the same workspace, so nobody can find out the names of others. */
async function requirePeople(db: Transaction<DataDatabase>, tableId: string, ids: Set<string>) {
  if (ids.size === 0) return;
  const { rows } = await sql<{ id: string }>`
    select m."userId" as id from public.workspace_member m
    join public.base b on b."workspaceId" = m."workspaceId"
    join public."table" t on t."baseId" = b.id
    where t.id = ${tableId} and m."userId" = any(${[...ids]}::text[])`.execute(db);
  for (const { id } of rows) ids.delete(id);
  const [missing] = ids;
  if (missing) throw new BadRequestException(`Nobody in this workspace has the ID ${missing}`);
}
