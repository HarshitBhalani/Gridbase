'use client';

import { useQuery } from '@tanstack/react-query';
import { use } from 'react';
import { BaseShell, TableTabs } from '@/components/base-shell';
import { TableView } from '@/components/grid/table-view';
import { QueryState } from '@/components/query-state';
import { api } from '@/lib/api';
import { useBases } from '@/lib/bases';

export default function TablePage({ params, searchParams }: PageProps<'/app/tables/[tableId]'>) {
  const { tableId } = use(params);
  const { view, import: importNow } = use(searchParams);
  const table = useQuery({ queryKey: ['table', tableId], queryFn: () => api.getTable(tableId) });
  const { data: bases } = useBases().query;
  // Usually known before the table is loaded, so that the header can stay.
  const baseId =
    table.data?.baseId ?? bases?.find(({ tables }) => tables.some(({ id }) => id === tableId))?.id;

  const content = (
    <QueryState query={table}>
      {(data) => (
        <>
          <h1 className="sr-only">{data.name}</h1>
          <TableView
            key={data.id}
            table={data}
            viewId={typeof view === 'string' ? view : undefined}
            importNow={importNow !== undefined}
          />
        </>
      )}
    </QueryState>
  );
  if (!baseId) return <main className="flex-1">{content}</main>;
  return (
    <BaseShell baseId={baseId} tab="data">
      <TableTabs baseId={baseId} tableId={tableId} />
      {content}
    </BaseShell>
  );
}
