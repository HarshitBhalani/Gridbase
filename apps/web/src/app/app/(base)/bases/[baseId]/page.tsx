'use client';

import { can } from '@gridbase/shared';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { use, useEffect } from 'react';
import { BaseShell, TableTabs } from '@/components/base-shell';
import { QueryState } from '@/components/query-state';
import { baseQuery } from '@/lib/tables';

/** Goes on to the first table. Only a base without tables stays here. */
export default function BasePage({ params }: PageProps<'/app/bases/[baseId]'>) {
  const { baseId } = use(params);
  const router = useRouter();
  const base = useQuery(baseQuery(baseId));
  const first = base.data?.tables[0]?.id;

  useEffect(() => {
    if (first) router.replace(`/app/tables/${first}`);
  }, [first, router]);

  return (
    <BaseShell baseId={baseId} tab="data">
      <QueryState query={base}>
        {({ tables, role }) => {
          if (tables.length > 0) return null;
          const canBuild = can(role, 'build');
          return (
            <>
              {canBuild && <TableTabs baseId={baseId} />}
              <p className="grid flex-1 place-items-center bg-muted/60 p-6 text-center text-muted-foreground">
                No tables yet.{' '}
                {canBuild
                  ? 'Use “Add or import” above to create the first one.'
                  : 'Owners and creators can add one.'}
              </p>
            </>
          );
        }}
      </QueryState>
    </BaseShell>
  );
}
