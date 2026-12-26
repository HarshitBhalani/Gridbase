'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { use } from 'react';
import { QueryState } from '@/components/query-state';
import { RecordsTable } from '@/components/table/records-table';
import { api } from '@/lib/api';

export default function TablePage({ params }: PageProps<'/app/tables/[tableId]'>) {
  const { tableId } = use(params);
  const table = useQuery({ queryKey: ['table', tableId], queryFn: () => api.getTable(tableId) });

  return (
    <main className="flex w-full flex-col gap-4 px-6 py-6">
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
            <RecordsTable table={data} />
          </>
        )}
      </QueryState>
    </main>
  );
}
