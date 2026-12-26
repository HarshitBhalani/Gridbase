'use client';

import { useQuery } from '@tanstack/react-query';
import { use } from 'react';
import { Grid } from '@/components/grid/grid';
import { QueryState } from '@/components/query-state';
import { TableTabs } from '@/components/table-tabs';
import { api } from '@/lib/api';

export default function TablePage({ params, searchParams }: PageProps<'/app/tables/[tableId]'>) {
  const { tableId } = use(params);
  const { view } = use(searchParams);
  const table = useQuery({ queryKey: ['table', tableId], queryFn: () => api.getTable(tableId) });

  return (
    <main className="flex h-[calc(100dvh-3rem)] w-full flex-col">
      <QueryState query={table}>
        {(data) => (
          <>
            <h1 className="sr-only">{data.name}</h1>
            <TableTabs baseId={data.baseId} table={data} />
            <Grid key={data.id} table={data} viewId={typeof view === 'string' ? view : undefined} />
          </>
        )}
      </QueryState>
    </main>
  );
}
