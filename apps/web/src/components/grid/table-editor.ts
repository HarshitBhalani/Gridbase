import {
  MAX_IDS_PER_REQUEST,
  MAX_RECORDS_PER_WRITE,
  type CellValue,
  type RecordPage,
  type TableRecord,
} from '@gridbase/shared';
import type { InfiniteData, QueryClient } from '@tanstack/react-query';
import { api, type RecordValues } from '@/lib/api';

export type RecordPages = InfiniteData<RecordPage, string | null>;
export const recordsKey = (tableId: string) => ['records', tableId];

export interface Change {
  id: string;
  fieldId: string;
  before: CellValue;
  after: CellValue;
}

/** One undoable action. A paste, for example, can change cells and create records. */
interface Step {
  changes: Change[];
  created: string[];
  deleted: string[];
}

export interface EditorState {
  canUndo: boolean;
  canRedo: boolean;
  saving: boolean;
  error: string | null;
}

const MAX_STEPS = 100;

/**
 * Makes every change to the records of one table. Changes show at once, are saved one after
 * another in the order they were made, and are taken back if saving fails.
 */
export class TableEditor {
  private undoSteps: Step[] = [];
  private redoSteps: Step[] = [];
  private queue = Promise.resolve();
  private pending = 0;
  private error: string | null = null;
  private reloadWhenIdle = false;
  private readonly listeners = new Set<() => void>();
  private state: EditorState = { canUndo: false, canRedo: false, saving: false, error: null };

  constructor(
    private readonly client: QueryClient,
    private readonly tableId: string,
  ) {}

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  readonly getState = () => this.state;

  /** The records loaded so far, including changes that are still being saved. */
  records(): TableRecord[] {
    return this.pages()?.pages.flatMap((page) => page.records) ?? [];
  }

  hasMore(): boolean {
    return Boolean(this.pages()?.pages.at(-1)?.nextCursor);
  }

  /** Resolves when the change is saved, or has failed and was taken back. */
  apply(
    { changes = [], deleted = [] }: Partial<Omit<Step, 'created'>>,
    newRecords: RecordValues[] = [],
  ): Promise<void> {
    if (changes.length + deleted.length + newRecords.length === 0) return Promise.resolve();
    const step: Step = { changes, deleted, created: [] };
    this.undoSteps = [...this.undoSteps, step].slice(-MAX_STEPS);
    this.redoSteps = [];
    return this.enqueue(step, 'after', newRecords, (saved) => {
      // Only what was saved can be undone.
      Object.assign(step, saved);
      if (step.changes.length + step.created.length + step.deleted.length === 0) {
        this.undoSteps = this.undoSteps.filter((other) => other !== step);
      }
    });
  }

  undo(): Promise<void> {
    const step = this.undoSteps.pop();
    if (!step) return Promise.resolve();
    this.redoSteps.push(step);
    return this.enqueue(step, 'before', [], () => {
      this.redoSteps = this.redoSteps.filter((other) => other !== step);
      this.undoSteps.push(step);
    });
  }

  redo(): Promise<void> {
    const step = this.redoSteps.pop();
    if (!step) return Promise.resolve();
    this.undoSteps.push(step);
    return this.enqueue(step, 'after', [], () => {
      this.undoSteps = this.undoSteps.filter((other) => other !== step);
      this.redoSteps.push(step);
    });
  }

  /** For when a field is gone and old steps can no longer be repeated. */
  clearHistory() {
    this.undoSteps = [];
    this.redoSteps = [];
    this.notify();
  }

  /** Loads the records again, after pending changes are saved. */
  reload() {
    this.reloadWhenIdle = true;
    this.reloadIfIdle();
  }

  private enqueue(
    step: Step,
    side: 'before' | 'after',
    newRecords: RecordValues[],
    onFailure: (saved: Step) => void,
  ): Promise<void> {
    this.stopLoading();
    this.setCells(step.changes, side);
    this.removeRows(side === 'after' ? step.deleted : step.created);
    this.error = null;
    this.pending++;
    this.notify();

    const saved: Step = { changes: [], created: [], deleted: [] };
    this.queue = this.queue
      .then(() => this.save(step, side, newRecords, saved))
      .catch((error: unknown) => {
        this.error = error instanceof Error ? error.message : 'Something went wrong. Try again.';
        const lost = step.changes.filter((change) => !saved.changes.includes(change));
        this.setCells(lost, side === 'after' ? 'before' : 'after');
        this.reloadWhenIdle = true;
        onFailure(saved);
      })
      .then(() => {
        this.pending--;
        this.reloadIfIdle();
        this.notify();
      });
    return this.queue;
  }

  private async save(
    step: Step,
    side: 'before' | 'after',
    newRecords: RecordValues[],
    saved: Step,
  ) {
    const { tableId } = this;
    const [remove, restore] =
      side === 'after' ? [step.deleted, step.created] : [step.created, step.deleted];

    for (const ids of chunks(remove, MAX_IDS_PER_REQUEST)) {
      await api.deleteRecords(tableId, ids);
      saved.deleted.push(...ids);
    }
    // Created records were not known yet if this was undone right away.
    this.removeRows(remove);

    const byRecord = [...Map.groupBy(step.changes, (change) => change.id)];
    for (const group of chunks(byRecord, MAX_RECORDS_PER_WRITE)) {
      const records = group.map(([id, changes]) => ({
        id,
        values: Object.fromEntries(changes.map((change) => [change.fieldId, change[side]])),
      }));
      await api.updateRecords(tableId, records);
      saved.changes.push(...group.flatMap(([, changes]) => changes));
    }

    for (const ids of chunks(restore, MAX_IDS_PER_REQUEST)) {
      await api.restoreRecords(tableId, ids);
      // Only the server knows their place among the other records.
      this.reloadWhenIdle = true;
    }

    for (const values of chunks(newRecords, MAX_RECORDS_PER_WRITE)) {
      const created = await api.createRecords(
        tableId,
        values.map((item) => ({ values: item })),
      );
      saved.created.push(...created.map(({ id }) => id));
      step.created = saved.created;
      this.appendRows(created);
    }
  }

  private pages() {
    return this.client.getQueryData<RecordPages>(recordsKey(this.tableId));
  }

  private changePages(change: (records: TableRecord[], isLast: boolean) => TableRecord[]) {
    this.client.setQueryData<RecordPages>(
      recordsKey(this.tableId),
      (data) =>
        data && {
          ...data,
          pages: data.pages.map((page, index) => {
            const records = change(page.records, index === data.pages.length - 1);
            return records === page.records ? page : { ...page, records };
          }),
        },
    );
  }

  private setCells(changes: Change[], side: 'before' | 'after') {
    if (changes.length === 0) return;
    const byRecord = Map.groupBy(changes, (change) => change.id);
    this.changePages((records) =>
      records.map((record) => {
        const cells = byRecord.get(record.id);
        if (!cells) return record;
        const values = cells.map((change) => [change.fieldId, change[side]] as const);
        return { ...record, values: { ...record.values, ...Object.fromEntries(values) } };
      }),
    );
  }

  private removeRows(ids: string[]) {
    if (ids.length === 0) return;
    const gone = new Set(ids);
    this.changePages((records) => records.filter((record) => !gone.has(record.id)));
  }

  /** New records come last. With more pages to load, they appear when scrolled to. */
  private appendRows(created: TableRecord[]) {
    if (this.hasMore()) return;
    this.changePages((records, isLast) => (isLast ? [...records, ...created] : records));
  }

  /** An answer that is already on its way would overwrite the change with older data. */
  private stopLoading() {
    const queryKey = recordsKey(this.tableId);
    const query = this.client.getQueryState(queryKey);
    if (query?.fetchStatus !== 'fetching') return;
    // The grid asks for the next page again by itself, but not for a full reload.
    if (!query.fetchMeta?.fetchMore) this.reloadWhenIdle = true;
    void this.client.cancelQueries({ queryKey });
  }

  private reloadIfIdle() {
    if (this.pending > 0 || !this.reloadWhenIdle) return;
    this.reloadWhenIdle = false;
    void this.client.invalidateQueries({ queryKey: recordsKey(this.tableId) });
  }

  private notify() {
    this.state = {
      canUndo: this.undoSteps.length > 0,
      canRedo: this.redoSteps.length > 0,
      saving: this.pending > 0,
      error: this.error,
    };
    for (const listener of this.listeners) listener();
  }
}

function chunks<T>(items: T[], size: number): T[][] {
  return Array.from({ length: Math.ceil(items.length / size) }, (_, index) =>
    items.slice(index * size, (index + 1) * size),
  );
}
