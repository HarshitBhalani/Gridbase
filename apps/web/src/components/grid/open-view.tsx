import {
  emptyValue,
  type TableRecord,
  type TableWithViews,
  type ViewLayout,
} from '@gridbase/shared';
import { useEffect, type ReactNode, type RefObject } from 'react';
import { RecordPanel } from '@/components/records/record-panel';
import { Button } from '@/components/ui/button';
import type { RecordValues } from '@/lib/api';
import type { EditorState, RecordPages, TableEditor } from './table-editor';
import type { useFields } from './use-fields';
import type { ViewDraft } from './view';

/** What a grid, kanban or calendar needs to show and change the records of a table. */
export interface OpenView {
  table: TableWithViews;
  /** All that are loaded so far. */
  records: TableRecord[];
  total: number;
  query: {
    data?: RecordPages;
    hasNextPage: boolean;
    isFetching: boolean;
    isFetchNextPageError: boolean;
    fetchNextPage: () => Promise<unknown>;
  };
  /** What the records on screen were asked for with, as JSON. */
  shown: string;
  /** Set while other records are on their way, after a change to the view. */
  switching: { isFetching: boolean; error: Error | null } | undefined;
  draft: ViewDraft;
  setDraft: (draft: ViewDraft) => void;
  layout: ViewLayout;
  setLayout: (change: ViewLayout) => void;
  editor: TableEditor;
  status: EditorState;
  notice: string | undefined;
  setNotice: (notice: string | undefined) => void;
  fieldActions: ReturnType<typeof useFields>;
  /** What the role of the person allows. */
  can: { edit: boolean; build: boolean; comment: boolean };
  /** The record in the panel. */
  openedId: string | undefined;
  setOpenedId: (id: string | undefined) => void;
  searchRef: RefObject<HTMLInputElement | null>;
}

/** Loads one page after the other for as long as more records are wanted. */
export function useMoreRecords({ query, shown }: OpenView, wanted: boolean) {
  const { hasNextPage, isFetching, isFetchNextPageError, fetchNextPage } = query;
  useEffect(() => {
    if (!wanted || !hasNextPage || isFetching || isFetchNextPageError) return;
    // Right after a switch, the query still points to the old view until all effects have run.
    const timer = setTimeout(() => void fetchNextPage());
    return () => clearTimeout(timer);
  }, [shown, wanted, hasNextPage, isFetching, isFetchNextPageError, fetchNextPage]);
}

/** Kanban and calendar need all records at once. This keeps them quick. */
const MAX_AT_ONCE = 2_000;

export function useAllRecords(view: OpenView) {
  useMoreRecords(view, view.records.length < MAX_AT_ONCE);
}

/** Says so when `useAllRecords` stopped before the end. */
export function NotAllRecords({ records, total, query }: OpenView) {
  if (query.isFetchNextPageError) return <LoadingFailed query={query} />;
  if (!query.hasNextPage || records.length < MAX_AT_ONCE) return null;
  return (
    <p role="status" className="px-4 pt-3 text-sm text-muted-foreground">
      Only {records.length.toLocaleString()} of {total.toLocaleString()} records are shown. Use a
      filter to see the others.
    </p>
  );
}

export function LoadingFailed({ query }: Pick<OpenView, 'query'>) {
  return (
    <div role="alert" className="sticky left-0 flex w-fit items-center gap-3 p-4 text-sm">
      More records could not be loaded.
      <Button variant="outline" size="sm" onClick={() => void query.fetchNextPage()}>
        Try again
      </Button>
    </div>
  );
}

/** Adds a record with these values and opens it. */
export async function addAndOpen(view: OpenView, values: RecordValues) {
  const { editor, setNotice, setOpenedId } = view;
  setNotice(undefined);
  const known = new Set(editor.records().map(({ id }) => id));
  await editor.apply({}, [values]);
  if (editor.getState().error) return;
  const added = editor.records().find(({ id }) => !known.has(id));
  if (added) setOpenedId(added.id);
  else setNotice('The new record was added, but there are too many to show it here.');
}

interface OpenedRecordProps {
  view: OpenView;
  /** In the order in which the panel goes through them. */
  records: TableRecord[];
  onMove?: (index: number) => void;
  onClose?: () => void;
}

export function OpenedRecord({ view, records, onMove, onClose }: OpenedRecordProps) {
  const { table, editor, status, openedId, setOpenedId, can } = view;
  const index = records.findIndex(({ id }) => id === openedId);
  const record = records[index];
  const go = (to: number) => {
    const next = record && records[to];
    if (!next) return undefined;
    return () => {
      setOpenedId(next.id);
      onMove?.(to);
    };
  };
  function close() {
    setOpenedId(undefined);
    onClose?.();
  }
  return (
    <RecordPanel
      record={record}
      tableId={table.id}
      // Hidden fields too: this is the place to see all of a record.
      fields={table.fields}
      onClose={close}
      role={table.role}
      onChange={
        can.edit
          ? ({ id: fieldId, type }, after) => {
              if (!record) return;
              const before = record.values[fieldId] ?? emptyValue(type);
              void editor.apply({ changes: [{ id: record.id, fieldId, before, after }] });
            }
          : undefined
      }
      error={status.error ? `Not saved. ${status.error}` : undefined}
      onPrevious={go(index - 1)}
      onNext={go(index + 1)}
      onDelete={
        can.edit
          ? () => {
              if (record) void editor.apply({ deleted: [record.id] });
              close();
            }
          : undefined
      }
    />
  );
}

/** The bar below the records. */
export function ViewFooter({ view, children }: { view: OpenView; children?: ReactNode }) {
  const { status, switching, notice, total } = view;
  return (
    <div className="flex min-h-11 flex-wrap items-center gap-x-2 gap-y-1 border-t px-2 py-1.5">
      {children}
      {status.error || switching?.error ? (
        <p role="alert" className="text-sm text-destructive">
          {status.error
            ? `Not saved. ${status.error}`
            : `The records could not be loaded. ${switching?.error?.message}`}
        </p>
      ) : (
        <p role="status" className="text-sm text-muted-foreground">
          {notice ?? (status.saving ? 'Saving…' : switching?.isFetching ? 'Loading…' : '')}
        </p>
      )}
      <p className="ml-auto px-2 text-sm text-muted-foreground">
        {total === 1 ? '1 record' : `${total.toLocaleString()} records`}
      </p>
    </div>
  );
}
