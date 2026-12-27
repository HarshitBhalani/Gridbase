import { parseCell, type CellValue, type Field } from '@gridbase/shared';

interface CopiedCell {
  field: Field;
  value: CellValue;
}
interface Copied {
  text: string;
  /** Where it comes from. */
  tableId: string;
  workspaceId: string | undefined;
  rows: CopiedCell[][];
}

/** The names of records, people and files are not enough to find them again. */
let last: Copied | undefined;

export const rememberCopy = (copied: Copied) => {
  last = copied;
};

/** Windows changes line breaks in the clipboard. */
const normal = (text: string) => text.replaceAll('\r\n', '\n');

/** What is behind a text, if it is the one that was copied last. */
export const recallCopy = (text: string) =>
  last && normal(last.text) === normal(text) ? last : undefined;

/** The value for a cell of `field` in `place`. Undefined when it does not fit. */
export function pastedValue(
  field: Field,
  text: string,
  copied: CopiedCell | undefined,
  from: Copied | undefined,
  place: Pick<Copied, 'tableId' | 'workspaceId'>,
): CellValue | undefined {
  if (!['LINK', 'USER', 'FILES'].includes(field.type)) return parseCell(field, text);
  // An empty cell fits everywhere.
  if (text === '') return null;
  if (!copied || !from || copied.field.type !== field.type) return undefined;
  const { value } = copied;
  switch (field.type) {
    case 'LINK': {
      const { tableId, single } = field.options;
      const several = Array.isArray(value) && value.length > 1;
      return copied.field.options.tableId === tableId && !(single && several) ? value : undefined;
    }
    case 'USER':
      return from.workspaceId === place.workspaceId ? value : undefined;
    default:
      // Files belong to one table.
      return from.tableId === place.tableId ? value : undefined;
  }
}
