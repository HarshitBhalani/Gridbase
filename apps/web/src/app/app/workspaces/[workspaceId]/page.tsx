'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { use } from 'react';
import { CreateButton } from '@/components/create-button';
import { ItemList } from '@/components/item-list';
import { ItemMenu } from '@/components/item-menu';
import { QueryState } from '@/components/query-state';
import { api } from '@/lib/api';

export default function WorkspacePage({ params }: PageProps<'/app/workspaces/[workspaceId]'>) {
  const { workspaceId } = use(params);
  const queryClient = useQueryClient();
  const queryKey = ['workspace', workspaceId];
  const workspace = useQuery({ queryKey, queryFn: () => api.getWorkspace(workspaceId) });
  const refresh = () => queryClient.invalidateQueries({ queryKey });

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-6 py-10">
      <QueryState query={workspace}>
        {({ name, bases }) => (
          <>
            <div className="flex items-end justify-between gap-4">
              <div className="min-w-0">
                <Link
                  href="/app"
                  className="text-sm text-muted-foreground underline-offset-4 hover:underline"
                >
                  Workspaces
                </Link>
                <h1 className="truncate text-2xl font-semibold tracking-tight">{name}</h1>
              </div>
              <CreateButton
                kind="base"
                onCreate={(baseName) => api.createBase(workspaceId, baseName).then(refresh)}
              />
            </div>
            <ItemList
              items={bases}
              empty="No bases yet. A base holds related tables, such as a CRM."
              href={(item) => `/app/bases/${item.id}`}
              menu={(item) => (
                <ItemMenu
                  kind="base"
                  name={item.name}
                  deleteWarning="All tables in it are deleted too."
                  onRename={(newName) => api.rename('bases', item.id, newName).then(refresh)}
                  onDelete={() => api.remove('bases', item.id).then(refresh)}
                />
              )}
            />
          </>
        )}
      </QueryState>
    </main>
  );
}
