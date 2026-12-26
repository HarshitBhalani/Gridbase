'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { use } from 'react';
import { Grid } from '@/components/grid/grid';
import { QueryState } from '@/components/query-state';
import { api } from '@/lib/api';

export default function TablePage({ params, searchParams }: PageProps<'/app/tables/[tableId]'>) {
  const { tableId } = use(params);
  const { view } = use(searchParams);
  const table = useQuery({ queryKey: ['table', tableId], queryFn: () => api.getTable(tableId) });

  return (
    <main className="flex h-[calc(100dvh-3rem)] w-full flex-col gap-3 px-4 pt-4">
      <QueryState query={table}>
        {(data) => (
          <>
            <div className="min-w-0">
              <Link
                href={`/app/bases/${data.baseId}`}
                className="text-sm text-muted-foreground underline-offset-4 hover:underline"
              >
                Back to base
              </Link>
              <h1 className="truncate text-2xl font-semibold tracking-tight">{data.name}</h1>
            </div>
            <Grid key={data.id} table={data} viewId={typeof view === 'string' ? view : undefined} />
          </>
        )}
      </QueryState>
    </main>
  );
}
