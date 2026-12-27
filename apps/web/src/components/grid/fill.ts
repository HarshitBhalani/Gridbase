import {
  emptyValue,
  RECORDS_PER_FILL,
  sameValue,
  type CellValue,
  type Field,
  type FillInput,
  type RecordQuery,
  type TableRecord,
} from '@gridbase/shared';
import { api } from '@/lib/api';
import { chunks, type TableEditor } from './table-editor';

/** The server answers up to four requests of a person at the same time. */
const AT_ONCE = 3;

export interface FillProgress {
  total: number;
  /** Records that Claude has looked at. */
  done: number;
  /** Those that it had a value for. */
  filled: number;
}

interface FillOptions extends Pick<FillInput, 'instruction' | 'readFieldIds'> {
  tableId: string;
  field: Field;
  editor: TableEditor;
  /** Which records to go through, from the first one on. */
  query: RecordQuery;
  limit: number;
  onlyEmpty: boolean;
  signal: AbortSignal;
  onProgress: (progress: FillProgress) => void;
}

/** A checkbox is empty while it is not ticked. */
const isEmpty = (value: CellValue | undefined) =>
  value === undefined || value === null || value === false;

/**
 * Asks Claude for the values of a field, some records at a time. Every answer is saved as soon as
 * it is there, so nothing that was paid for gets lost when a later one fails.
 */
export async function fillField(options: FillOptions): Promise<void> {
  const { tableId, field, editor, instruction, readFieldIds, signal, onProgress } = options;
  await editor.idle();
  const records = await findRecords(options);
  const progress = { total: records.length, done: 0, filled: 0 };
  onProgress({ ...progress });

  const waiting = chunks(records, RECORDS_PER_FILL);
  const group = {};
  async function work() {
    for (let batch = waiting.shift(); batch; batch = waiting.shift()) {
      const input = {
        fieldId: field.id,
        instruction,
        readFieldIds,
        recordIds: batch.map(({ id }) => id),
      };
      const { cells } = await api.fillCells(tableId, input, signal);
      const values = new Map(cells.map(({ id, value }) => [id, value]));
      const changes = batch.flatMap(({ id, values: { [field.id]: old } }) => {
        const before = old ?? emptyValue(field.type);
        const after = values.get(id) ?? before;
        return sameValue(after, before) ? [] : [{ id, fieldId: field.id, before, after }];
      });
      await editor.apply({ changes, group });
      const { error } = editor.getState();
      if (error) throw new Error(error);
      progress.done += batch.length;
      progress.filled += cells.length;
      onProgress({ ...progress });
    }
  }
  const results = await Promise.allSettled(
    Array.from({ length: AT_ONCE }, () =>
      work().catch((error: unknown) => {
        // The others finish what they have begun.
        waiting.length = 0;
        throw error;
      }),
    ),
  );
  const failed = results.find((result) => result.status === 'rejected');
  if (failed) throw failed.reason;
}

/** Found before anything changes, because changed records can move to another place in the view. */
async function findRecords({ tableId, field, query, limit, onlyEmpty, signal }: FillOptions) {
  const found: TableRecord[] = [];
  let cursor: string | null = null;
  do {
    signal.throwIfAborted();
    const page = await api.queryRecords(tableId, query, cursor);
    found.push(...page.records.filter(({ values }) => !onlyEmpty || isEmpty(values[field.id])));
    cursor = page.nextCursor;
  } while (cursor && found.length < limit);
  return found.slice(0, limit);
}
