'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { use } from 'react';
import { CreateButton } from '@/components/create-button';
import { ItemList } from '@/components/item-list';
import { ItemMenu } from '@/components/item-menu';
import { QueryState } from '@/components/query-state';
import { buttonVariants } from '@/components/ui/button';
import { api } from '@/lib/api';

export default function BasePage({ params }: PageProps<'/app/bases/[baseId]'>) {
  const { baseId } = use(params);
  const queryClient = useQueryClient();
  const queryKey = ['base', baseId];
  const base = useQuery({ queryKey, queryFn: () => api.getBase(baseId) });
  const refresh = () => queryClient.invalidateQueries({ queryKey });

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-6 py-10">
      <QueryState query={base}>
        {({ name, workspaceId, tables }) => (
          <>
            <div className="flex items-end justify-between gap-4">
              <div className="min-w-0">
                <Link
                  href={`/app/workspaces/${workspaceId}`}
                  className="text-sm text-muted-foreground underline-offset-4 hover:underline"
                >
                  Back to workspace
                </Link>
                <h1 className="truncate text-2xl font-semibold tracking-tight">{name}</h1>
              </div>
              <div className="flex gap-2">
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
              </div>
            </div>
            <ItemList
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
