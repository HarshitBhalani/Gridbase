'use client';

import { isComputed, type CellValue, type Field, type InterfaceView } from '@gridbase/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import { QueryState } from '@/components/query-state';
import { RecordPanel } from '@/components/records/record-panel';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/utils';
import { ElementCard, type OpenedRecord } from './element-card';
import { widthClasses } from './elements';
import { InterfaceFrame } from './interface-frame';

interface InterfaceViewerProps {
  /** Where the API has it: by its ID for members, by its link for everyone else. */
  path: string;
  pageId: string | undefined;
  /** Shown when there is no such interface or page. */
  missing: ReactNode;
}

/** The published pages of an interface. */
export function InterfaceViewer({ path, pageId, missing }: InterfaceViewerProps) {
  const query = useQuery({
    queryKey: ['view', path, pageId ?? null],
    queryFn: () => api.viewInterface(path, pageId),
    placeholderData: keepPreviousData,
    // Many visitors at once can mean a short wait.
    retry: (count, error) => count < 3 && !(error instanceof ApiError && error.status !== 429),
  });
  const status = query.error instanceof ApiError ? query.error.status : undefined;
  if (!query.data && (status === 400 || status === 404)) return missing;
  return <QueryState query={query}>{(view) => <Viewer path={path} view={view} />}</QueryState>;
}

function Viewer({ path, view }: { path: string; view: InterfaceView }) {
  const [opened, setOpened] = useState<OpenedRecord>();
  const { id, name, pages, page } = view;
  return (
    <InterfaceFrame
      id={id}
      name={name}
      pages={pages}
      pageId={page?.id}
      href={(next) => `?page=${next}`}
    >
      {page ? (
        <>
          <h1 className="mb-4 text-2xl font-semibold tracking-tight">{page.name}</h1>
          <div className="grid grid-cols-12 gap-4">
            {page.elements.map((element) => (
              <div key={element.id} className={cn('min-w-0', widthClasses[element.width])}>
                <ElementCard
                  element={element}
                  onOpen={setOpened}
                  loadMore={(cursor) => api.viewMore(path, page.id, element.id, cursor)}
                />
              </div>
            ))}
          </div>
          {page.elements.length === 0 && (
            <p className="text-muted-foreground">This page is empty.</p>
          )}
        </>
      ) : (
        <p className="text-muted-foreground">Nothing has been published here yet.</p>
      )}
      <OpenRecord opened={opened} onOpen={setOpened} />
    </InterfaceFrame>
  );
}

interface OpenRecordProps {
  opened: OpenedRecord | undefined;
  onOpen: Dispatch<SetStateAction<OpenedRecord | undefined>>;
}

/** The panel for a record of a page. Changes are saved right away where they are allowed. */
export function OpenRecord({ opened, onOpen }: OpenRecordProps) {
  const queryClient = useQueryClient();
  const save = useMutation({
    mutationFn: ({ editIn, id, field, value }: Edit) =>
      api.updateRecords(editIn, [{ id, values: { [field.id]: value } }]),
    // One after the other, so the last change wins.
    scope: { id: 'record-panel' },
    // Saving a cell can change those that are worked out from it.
    onSuccess: ([saved]) =>
      onOpen(
        (current) =>
          current &&
          saved && {
            ...current,
            records: current.records.map((other) => {
              if (other.id !== saved.id) return other;
              const computed = current.fields.filter(({ type }) => isComputed(type));
              const values = computed.map(({ id }) => [id, saved.values[id] ?? null] as const);
              return { ...other, values: { ...other.values, ...Object.fromEntries(values) } };
            }),
          },
      ),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ['view'] });
      void queryClient.invalidateQueries({ queryKey: ['element'] });
      void queryClient.invalidateQueries({ queryKey: ['records'] });
    },
  });
  if (!opened) return <RecordPanel record={undefined} fields={[]} onClose={() => {}} />;

  const { editIn, fields, records, index } = opened;
  const record = records[index]!;
  const go = (next: number) =>
    records[next] ? () => onOpen({ ...opened, index: next }) : undefined;
  function change(field: Field, value: CellValue) {
    const { id } = record;
    // The last change can come while the panel closes, which must not open it again.
    onOpen(
      (current) =>
        current && {
          ...current,
          records: current.records.map((other) =>
            other.id === id ? { ...other, values: { ...other.values, [field.id]: value } } : other,
          ),
        },
    );
    save.mutate({ editIn: editIn!, id, field, value });
  }
  return (
    <RecordPanel
      record={record}
      tableId={editIn ?? undefined}
      fields={fields}
      onClose={() => {
        save.reset();
        onOpen(undefined);
      }}
      onChange={editIn ? change : undefined}
      error={save.error ? `Not saved. ${save.error.message}` : undefined}
      onPrevious={go(index - 1)}
      onNext={go(index + 1)}
    />
  );
}

interface Edit {
  editIn: string;
  id: string;
  field: Field;
  value: CellValue;
}
