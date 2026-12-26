'use client';

import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { use, useEffect } from 'react';
import { BaseShell, TableTabs } from '@/components/base-shell';
import { QueryState } from '@/components/query-state';
import { api } from '@/lib/api';

/** Goes on to the first table. Only a base without tables stays here. */
export default function BasePage({ params }: PageProps<'/app/bases/[baseId]'>) {
  const { baseId } = use(params);
  const router = useRouter();
  const base = useQuery({ queryKey: ['base', baseId], queryFn: () => api.getBase(baseId) });
  const first = base.data?.tables[0]?.id;

  useEffect(() => {
    if (first) router.replace(`/app/tables/${first}`);
  }, [first, router]);

  return (
    <BaseShell baseId={baseId} tab="data">
      <QueryState query={base}>
        {({ tables }) =>
          tables.length === 0 && (
            <>
              <TableTabs baseId={baseId} />
              <p className="grid flex-1 place-items-center bg-muted/60 p-6 text-center text-muted-foreground">
                No tables yet. Use “Add or import” above to create the first one.
              </p>
            </>
          )
        }
      </QueryState>
    </BaseShell>
  );
}
