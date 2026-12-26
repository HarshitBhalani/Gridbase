'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { use } from 'react';
import { CreateButton } from '@/components/create-button';
import { ItemList } from '@/components/item-list';
import { ItemMenu } from '@/components/item-menu';
import { PageHeader } from '@/components/page-header';
import { QueryState } from '@/components/query-state';
import { buttonVariants } from '@/components/ui/button';
import { useWorkspacePath } from '@/lib/use-workspace-path';
import { api } from '@/lib/api';

export default function BasePage({ params }: PageProps<'/app/bases/[baseId]'>) {
  const { baseId } = use(params);
  const queryClient = useQueryClient();
  const queryKey = ['base', baseId];
  const base = useQuery({ queryKey, queryFn: () => api.getBase(baseId) });
  const pathTo = useWorkspacePath();
  const refresh = () => queryClient.invalidateQueries({ queryKey });

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-7 px-5 py-8 sm:px-8 sm:py-10">
      <QueryState query={base}>
        {({ name, workspaceId, tables }) => (
          <>
            <PageHeader title={name} path={pathTo(workspaceId)}>
              <Link
                href={`/app/bases/${baseId}/api`}
                className={buttonVariants({ variant: 'outline' })}
              >
                API
              </Link>
              <CreateButton
                kind="table"
                onCreate={(tableName) => api.createTable(baseId, tableName).then(refresh)}
              />
            </PageHeader>
            <ItemList
              tables
              items={tables}
              empty="No tables yet. Create the first one."
              href={(table) => `/app/tables/${table.id}`}
              menu={(table) => (
                <ItemMenu
                  kind="table"
                  name={table.name}
                  deleteWarning="All records in it are deleted too."
                  onRename={(newName) => api.rename('tables', table.id, newName).then(refresh)}
                  onDelete={() => api.remove('tables', table.id).then(refresh)}
                />
              )}
            />
          </>
        )}
      </QueryState>
    </main>
  );
}
