import {
  MAX_CONDITIONS,
  MAX_IDS_PER_REQUEST,
  MAX_RECORDS_PER_WRITE,
  type CellValue,
  type Field,
  type RecordPage,
  type Reference,
  type TableDetail,
  type TableRecord,
} from '@gridbase/shared';
import { infiniteQueryOptions, type InfiniteData, type QueryClient } from '@tanstack/react-query';
import { api, ApiError, type RecordValues } from '@/lib/api';

export type RecordPages = InfiniteData<RecordPage, string | null>;

/** `view` is a RecordQuery as JSON, which makes it easy to compare. */
export const recordsQuery = (tableId: string, view: string) =>
  infiniteQueryOptions({
    queryKey: ['records', tableId, view],
    queryFn: ({ pageParam }) => api.queryRecords(tableId, JSON.parse(view), pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    // Reloading by itself could overwrite changes that are being saved.
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    // Changes are only applied to the records on screen, so others are always loaded again.
    gcTime: 0,
  });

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
  /** Steps in a row that share this are undone together. */
  group?: object;
}

interface NewRecords {
  records: RecordValues[];
  onCreated?: (count: number) => void;
}
const NOTHING_NEW: NewRecords = { records: [] };

export interface EditorState {
  canUndo: boolean;
  canRedo: boolean;
  saving: boolean;
  error: string | null;
}

const MAX_STEPS = 100;
/** The server takes up to 1 MB, including what is around the records. */
const MAX_BATCH_BYTES = 900_000;

/**
 * Makes every change to the records of one table. Changes show at once, are saved one after
 * another in the order they were made, and are taken back if saving fails.
 */
export class TableEditor {
  private undoSteps: Step[] = [];
  private redoSteps: Step[] = [];
  private queue = Promise.resolve();
  private pending = 0;
  /** The changes of all steps that are not being saved yet, in their order. */
  private readonly waiting: Change[][] = [];
  private error: string | null = null;
  private reloadWhenIdle = false;
  private changedWhileSwitching = false;
  private readonly listeners = new Set<() => void>();
  private state: EditorState = { canUndo: false, canRedo: false, saving: false, error: null };

  constructor(
    private readonly client: QueryClient,
    private readonly tableId: string,
    private view: string,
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

  /** Call when the records of another view start loading, and `show` once they are on screen. */
  startSwitch() {
    this.changedWhileSwitching = this.pending > 0;
  }

  show(view: string) {
    if (view === this.view) return;
    this.view = view;
    // The records may have been read before these changes were saved.
    if (this.changedWhileSwitching) this.reload();
  }

  /** Resolves when the change is saved, or has failed and was taken back. */
  apply(
    { changes = [], deleted = [], group }: Partial<Omit<Step, 'created'>>,
    newRecords: RecordValues[] = [],
    /** Called with the number of new records saved so far. */
    onCreated?: (count: number) => void,
  ): Promise<void> {
    if (changes.length + deleted.length + newRecords.length === 0) return Promise.resolve();
    const step: Step = { changes: this.withMovedLinks(changes), deleted, created: [], group };
    this.undoSteps = [...this.undoSteps, step].slice(-MAX_STEPS);
    this.redoSteps = [];
    const create = { records: newRecords, onCreated };
    return this.enqueue(step, 'after', create, (saved) => {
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
    const done = this.enqueue(step, 'before', NOTHING_NEW, (_, canRetry) => {
      this.redoSteps = this.redoSteps.filter((other) => other !== step);
      if (canRetry) this.undoSteps.push(step);
    });
    return isTogether(step, this.undoSteps.at(-1)) ? this.undo() : done;
  }

  redo(): Promise<void> {
    const step = this.redoSteps.pop();
    if (!step) return Promise.resolve();
    this.undoSteps.push(step);
    const done = this.enqueue(step, 'after', NOTHING_NEW, (_, canRetry) => {
      this.undoSteps = this.undoSteps.filter((other) => other !== step);
      if (canRetry) this.redoSteps.push(step);
    });
    return isTogether(step, this.redoSteps.at(-1)) ? this.redo() : done;
  }

  /** Resolves when everything done so far is saved. */
  idle(): Promise<void> {
    return this.queue;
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
    create: NewRecords,
    /** `canRetry`: not if the server refused it, because it would do that again. */
    onFailure: (saved: Step, canRetry: boolean) => void,
  ): Promise<void> {
    this.stopLoading();
    this.changedWhileSwitching = true;
    const notLoaded = new Set(step.changes.map(({ id }) => id));
    for (const { id } of this.records()) notLoaded.delete(id);
    // Undo can bring a record back into the search or filter.
    if (notLoaded.size > 0 || this.changesOthers(step)) this.reloadWhenIdle = true;
    this.setCells(step.changes, side);
    this.removeRows(side === 'after' ? step.deleted : step.created);
    this.error = null;
    this.pending++;
    this.waiting.push(step.changes);
    this.notify();

    const saved: Step = { changes: [], created: [], deleted: [] };
    this.queue = this.queue
      .then(() => {
        this.waiting.shift();
        return this.save(step, side, create, saved);
      })
      .catch((error: unknown) => {
        this.error = error instanceof Error ? error.message : 'Something went wrong. Try again.';
        const kept = new Set(saved.changes);
        const lost = step.changes.filter((change) => !kept.has(change));
        this.setCells(lost, side === 'after' ? 'before' : 'after');
        this.reloadWhenIdle = true;
        const refused = error instanceof ApiError && [400, 404].includes(error.status);
        onFailure(saved, !refused);
      })
      .then(() => {
        this.pending--;
        this.reloadIfIdle();
        void this.client.invalidateQueries({ queryKey: ['activity', this.tableId] });
        this.notify();
      });
    return this.queue;
  }

  private async save(step: Step, side: 'before' | 'after', create: NewRecords, saved: Step) {
    const { tableId } = this;
    const [remove, restore] =
      side === 'after' ? [step.deleted, step.created] : [step.created, step.deleted];

    for (const ids of chunks(remove, MAX_IDS_PER_REQUEST)) {
      await api.deleteRecords(tableId, ids);
      saved.deleted.push(...ids);
    }
    // Created records were not known yet if this was undone right away.
    this.removeRows(remove);

    if (create !== NOTHING_NEW) step.changes.push(...(await this.findMovedLinks(step.changes)));
    const byRecord = [...Map.groupBy(step.changes, (change) => change.id)];
    for (const group of batches(byRecord)) {
      const records = group.map(([id, changes]) => ({
        id,
        values: Object.fromEntries(changes.map((change) => [change.fieldId, change[side]])),
      }));
      this.showSaved(await api.updateRecords(tableId, records));
      saved.changes = saved.changes.concat(...group.map(([, changes]) => changes));
    }

    for (const ids of chunks(restore, MAX_IDS_PER_REQUEST)) {
      await api.restoreRecords(tableId, ids);
      // Only the server knows their place among the other records.
      this.reloadWhenIdle = true;
    }

    for (const values of batches(create.records)) {
      const created = await api.createRecords(
        tableId,
        values.map((item) => ({ values: item })),
      );
      saved.created.push(...created.map(({ id }) => id));
      step.created = saved.created;
      this.appendRows(created);
      create.onCreated?.(saved.created.length);
    }
  }

  private get queryKey() {
    return recordsQuery(this.tableId, this.view).queryKey;
  }

  private pages(): RecordPages | undefined {
    return this.client.getQueryData(this.queryKey);
  }

  /** `notShown` counts new records that are not part of the loaded pages. */
  private changePages(
    change: (records: TableRecord[], isLast: boolean) => TableRecord[],
    notShown = 0,
  ) {
    this.client.setQueryData<RecordPages>(this.queryKey, (data) => {
      if (!data) return;
      let added = notShown;
      const pages = data.pages.map((page, index) => {
        const records = change(page.records, index === data.pages.length - 1);
        added += records.length - page.records.length;
        return records === page.records ? page : { ...page, records };
      });
      const [first] = pages;
      if (first && added !== 0) pages[0] = { ...first, total: (first.total ?? 0) + added };
      return { ...data, pages };
    });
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

  /** Saving a cell can change others of the same record: formulas, lookups, when it was changed. */
  private showSaved(records: TableRecord[]) {
    const saved = new Map(records.map((record) => [record.id, record]));
    const newer = Map.groupBy(this.waiting.flat(), ({ id }) => id);
    this.changePages((shown) =>
      shown.map((record) => {
        const now = saved.get(record.id);
        if (!now) return record;
        // What was changed since then has yet to be saved.
        const kept = newer.get(record.id)?.map(({ fieldId }) => [fieldId, record.values[fieldId]]);
        return kept ? { ...now, values: { ...now.values, ...Object.fromEntries(kept) } } : now;
      }),
    );
  }

  private linkFields(changes: Change[]) {
    const changed = new Set(changes.map(({ fieldId }) => fieldId));
    const fieldsOf = (tableId: string | undefined): Field[] =>
      this.client.getQueryData<TableDetail>(['table', tableId])?.fields ?? [];
    return fieldsOf(this.tableId)
      .filter(({ id, type }) => type === 'LINK' && changed.has(id))
      .map(({ id, options }) => ({
        id,
        tableId: options.tableId,
        inverseId: options.inverseId,
        inverse: fieldsOf(options.tableId).find((field) => field.id === options.inverseId),
      }));
  }

  /** Whether links show up in other records too, or may have been taken from them. */
  private changesOthers({ changes, deleted }: Step): boolean {
    const others = this.linkFields(changes);
    if (others.some(({ inverse, tableId }) => tableId === this.tableId || !inverse)) return true;
    if (others.some(({ inverse }) => inverse?.options.single)) return true;
    const fields = this.client.getQueryData<TableDetail>(['table', this.tableId])?.fields;
    return deleted.length > 0 && Boolean(fields?.some((f) => f.options.tableId === this.tableId));
  }

  /**
   * Where a record can only be linked once, linking it takes it from another record. That is part
   * of the step, so that undo gives it back.
   */
  private withMovedLinks(changes: Change[]): Change[] {
    const moved = this.linkFields(changes)
      .filter(({ inverse }) => inverse?.options.single)
      .flatMap(({ id }) => movedLinks(id, changes, this.records()));
    return [...changes, ...moved];
  }

  /** The same for records that are not on screen, which only the server knows. */
  private async findMovedLinks(changes: Change[]): Promise<Change[]> {
    const moved: Change[] = [];
    for (const { id: fieldId, tableId, inverseId, inverse } of this.linkFields(changes)) {
      const added = [...newLinks(fieldId, changes)];
      if (added.length === 0) continue;
      const { fields } = inverse ? { fields: [inverse] } : await api.getTable(tableId!);
      if (!fields.find(({ id }) => id === inverseId)?.options.single) continue;
      for (const ids of chunks(added, MAX_CONDITIONS)) {
        const conditions = ids.map((value) => ({ fieldId, operator: 'is' as const, value }));
        const { records } = await api.queryRecords(
          this.tableId,
          { filter: { match: 'any', conditions } },
          null,
        );
        moved.push(...movedLinks(fieldId, changes, records));
      }
    }
    return moved;
  }

  private removeRows(ids: string[]) {
    if (ids.length === 0) return;
    const gone = new Set(ids);
    this.changePages((records) => records.filter((record) => !gone.has(record.id)));
  }

  /** New records come last. With more pages to load, they appear when scrolled to. */
  private appendRows(created: TableRecord[]) {
    if (this.hasMore()) this.changePages((records) => records, created.length);
    else this.changePages((records, isLast) => (isLast ? [...records, ...created] : records));
  }

  /** An answer that is already on its way would overwrite the change with older data. */
  private stopLoading() {
    const { queryKey } = this;
    const query = this.client.getQueryState(queryKey);
    if (query?.fetchStatus !== 'fetching') return;
    // The grid asks for the next page again by itself, but not for a full reload.
    if (!query.fetchMeta?.fetchMore) this.reloadWhenIdle = true;
    void this.client.cancelQueries({ queryKey });
  }

  private reloadIfIdle() {
    if (this.pending > 0 || !this.reloadWhenIdle) return;
    this.reloadWhenIdle = false;
    void this.client.invalidateQueries({ queryKey: this.queryKey });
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

const linked = (value: CellValue | undefined) => (value ?? []) as Reference[];

/** The records that these changes link to, and did not before. */
function newLinks(fieldId: string, changes: Change[]): Set<string> {
  const own = changes.filter((change) => change.fieldId === fieldId);
  const old = new Set(own.flatMap(({ id, before }) => linked(before).map((to) => id + to.id)));
  return new Set(
    own.flatMap(({ id, after }) =>
      linked(after).flatMap((to) => (old.has(id + to.id) ? [] : [to.id])),
    ),
  );
}

/** What the given records lose when the changes take their links. */
function movedLinks(fieldId: string, changes: Change[], records: TableRecord[]): Change[] {
  const taken = newLinks(fieldId, changes);
  const known = new Set(changes.flatMap((item) => (item.fieldId === fieldId ? [item.id] : [])));
  return records.flatMap(({ id, values }): Change[] => {
    const before = linked(values[fieldId]);
    const left = before.filter((record) => !taken.has(record.id));
    if (known.has(id) || left.length === before.length) return [];
    return [{ id, fieldId, before, after: left.length > 0 ? left : null }];
  });
}

const isTogether = (step: Step, next: Step | undefined) =>
  step.group !== undefined && step.group === next?.group;

export function chunks<T>(items: T[], size: number): T[][] {
  return Array.from({ length: Math.ceil(items.length / size) }, (_, index) =>
    items.slice(index * size, (index + 1) * size),
  );
}

/** Groups records so that each request stays within the limits for its count and its size. */
export function batches<T>(items: T[]): T[][] {
  const encoder = new TextEncoder();
  const result: T[][] = [];
  let bytes = Infinity;
  for (const item of items) {
    const size = encoder.encode(JSON.stringify(item)).length + 20;
    if (bytes + size > MAX_BATCH_BYTES || result.at(-1)!.length >= MAX_RECORDS_PER_WRITE) {
      result.push([]);
      bytes = 0;
    }
    result.at(-1)!.push(item);
    bytes += size;
  }
  return result;
}
