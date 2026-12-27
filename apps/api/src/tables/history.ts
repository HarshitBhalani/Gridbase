import {
  sameValue,
  valueTypeOf,
  type CellValue,
  type ChangeAction,
  type ChangedCell,
  type Field,
  type ShownValue,
  type TableRecord,
} from '@gridbase/shared';
import { sql, type Transaction } from 'kysely';
import type { DataDatabase } from './data-tables.js';

interface Change {
  id: string;
  cells?: ChangedCell[];
}

/** Long texts are not kept whole. */
const MAX_LENGTH = 1000;

/** The cells that are different now, given by name instead of by ID. */
export function changedCells(
  fields: Field[],
  before: TableRecord,
  after: TableRecord,
): ChangedCell[] {
  return fields.flatMap((field) => {
    const [old, now] = [before.values[field.id], after.values[field.id]];
    if (sameValue(old, now)) return [];
    return { fieldId: field.id, before: shownValue(field, old), after: shownValue(field, now) };
  });
}

function shownValue(field: Field, value: CellValue | undefined): ShownValue {
  if (value === undefined || value === null) return null;
  const nameOf = (id: unknown) => field.choices.find((choice) => choice.id === id)?.name;
  switch (valueTypeOf(field)) {
    case 'SELECT':
      return nameOf(value) ?? null;
    case 'MULTISELECT':
      return cut((value as string[]).flatMap((id) => nameOf(id) ?? []).join(', '));
    case 'REFERENCE':
    case 'FILES':
      return cut(
        [value as { name: string }]
          .flat()
          .map(({ name }) => name)
          .join(', '),
      );
    default:
      return typeof value === 'string' ? cut(value) : (value as number | boolean);
  }
}

/** Emoji take two places. Half of one cannot be stored. */
const cut = (text: string) =>
  text.length > MAX_LENGTH ? `${text.slice(0, MAX_LENGTH).replace(/[\uD800-\uDBFF]$/, '')}…` : text;

/** Notes down what was done to records. New ones know themselves who added them and when. */
export async function addHistory(
  db: Transaction<DataDatabase>,
  tableId: string,
  by: string | null,
  action: Exclude<ChangeAction, 'created'>,
  changes: Change[],
): Promise<void> {
  if (changes.length === 0) return;
  const rows = JSON.stringify(changes.map(({ id, cells = [] }) => ({ id, cells })));
  await sql`
    insert into public.record_change ("tableId", "recordId", action, by, cells)
    select ${tableId}, x.id, ${action}, ${by}, x.cells
    from jsonb_to_recordset(${rows}::jsonb) as x(id text, cells jsonb)`.execute(db);
}
