'use client';

import type { RecordPage, TableDetail, TableRecord } from '@gridbase/shared';
import {
  useInfiniteQuery,
  useMutation,
  useQueryClient,
  type InfiniteData,
} from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { ItemMenu } from '@/components/item-menu';
import { QueryState } from '@/components/query-state';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { Cell } from './cell';
import { FieldDialog } from './field-dialog';

type Records = InfiniteData<RecordPage, string | null>;

interface CellEdit {
  id: string;
  values: TableRecord['values'];
  previous: TableRecord['values'];
}

export function RecordsTable({ table }: { table: TableDetail }) {
  const { id: tableId, fields } = table;
  const queryClient = useQueryClient();
  const recordsKey = ['records', tableId];
  const [addingField, setAddingField] = useState(false);

  const query = useInfiniteQuery({
    queryKey: recordsKey,
    queryFn: ({ pageParam }) => api.listRecords(tableId, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
  });

  function changePages(change: (records: TableRecord[], isLast: boolean) => TableRecord[]) {
    queryClient.setQueryData<Records>(
      recordsKey,
      (data) =>
        data && {
          ...data,
          pages: data.pages.map((page, index) => ({
            ...page,
            records: change(page.records, index === data.pages.length - 1),
          })),
        },
    );
  }

  const setCells = (id: string, values: TableRecord['values']) =>
    changePages((records) =>
      records.map((record) =>
        record.id === id ? { ...record, values: { ...record.values, ...values } } : record,
      ),
    );

  const save = useMutation({
    mutationFn: ({ id, values }: CellEdit) => api.updateRecord(tableId, id, values),
    // One at a time, so quick edits of the same cell are stored in order.
    scope: { id: `save-${tableId}` },
    // Edits show at once and are taken back if saving fails.
    onMutate: ({ id, values }) => setCells(id, values),
    onSuccess: (_, { id, values }) => setCells(id, values),
    onError: (_, { id, previous }) => setCells(id, previous),
  });
  const add = useMutation({
    mutationFn: () => api.createRecord(tableId, {}),
    onSuccess: (created) => {
      // New records come last, so with more pages to load it is not visible yet.
      if (!query.hasNextPage) {
        changePages((records, isLast) => (isLast ? [...records, created] : records));
      }
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.deleteRecords(tableId, [id]),
    onSuccess: (_, id) => changePages((records) => records.filter((record) => record.id !== id)),
  });

  const refreshFields = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ['table', tableId] }),
      queryClient.invalidateQueries({ queryKey: recordsKey }),
    ]);
  const error = save.error ?? add.error ?? remove.error;

  return (
    <QueryState query={query}>
      {({ pages }) => {
        const records = pages.flatMap((page) => page.records);
        return (
          <div className="flex flex-col items-start gap-3">
            {error && (
              <p role="alert" className="text-sm text-destructive">
                Not saved. {error.message}
              </p>
            )}
            <div className="max-w-full overflow-x-auto rounded-lg border">
              <table className="border-collapse text-sm">
                <thead>
                  <tr className="border-b bg-muted/50 text-left">
                    {fields.map((field) => (
                      <th key={field.id} scope="col" className="min-w-48 border-r p-0 font-medium">
                        <div className="flex items-center justify-between gap-2 py-1 pr-1 pl-3">
                          <span className="max-w-60 truncate">{field.name}</span>
                          <ItemMenu
                            kind="field"
                            name={field.name}
                            deleteWarning="Its value is deleted from every record."
                            editDialog={(open, onOpenChange) => (
                              <FieldDialog
                                open={open}
                                onOpenChange={onOpenChange}
                                field={field}
                                onSubmit={({ name, choices }) =>
                                  api
                                    .updateField(field.id, {
                                      name,
                                      choices: field.type === 'SELECT' ? choices : undefined,
                                    })
                                    .then(refreshFields)
                                }
                              />
                            )}
                            onDelete={() => api.remove('fields', field.id).then(refreshFields)}
                          />
                        </div>
                      </th>
                    ))}
                    <th className="p-1">
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="New field"
                        onClick={() => setAddingField(true)}
                      >
                        <Plus />
                      </Button>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {records.map((record, index) => (
                    <tr key={record.id} className="border-b last:border-b-0">
                      {fields.map((field) => (
                        <td key={field.id} className="border-r p-0">
                          <Cell
                            field={field}
                            value={record.values[field.id] ?? null}
                            label={`${field.name}, row ${index + 1}`}
                            onChange={(value) =>
                              save.mutate({
                                id: record.id,
                                values: { [field.id]: value },
                                previous: { [field.id]: record.values[field.id] ?? null },
                              })
                            }
                          />
                        </td>
                      ))}
                      <td className="px-1">
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Delete row ${index + 1}`}
                          disabled={remove.isPending}
                          onClick={() => remove.mutate(record.id)}
                        >
                          <Trash2 />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {records.length === 0 && (
              <p className="text-muted-foreground">No records yet. Add the first one.</p>
            )}
            <div className="flex gap-2">
              <Button onClick={() => add.mutate()} disabled={add.isPending}>
                <Plus />
                New record
              </Button>
              {query.hasNextPage && (
                <Button
                  variant="outline"
                  onClick={() => query.fetchNextPage()}
                  disabled={query.isFetchingNextPage}
                >
                  Load more
                </Button>
              )}
            </div>
            <FieldDialog
              open={addingField}
              onOpenChange={setAddingField}
              onSubmit={({ choices, ...field }) =>
                api
                  .createField(tableId, {
                    ...field,
                    choices: choices.map(({ name }) => ({ name })),
                  })
                  .then(refreshFields)
              }
            />
          </div>
        );
      }}
    </QueryState>
  );
}
