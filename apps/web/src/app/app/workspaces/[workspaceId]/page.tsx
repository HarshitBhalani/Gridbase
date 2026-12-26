'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { use } from 'react';
import { CreateButton } from '@/components/create-button';
import { ItemList } from '@/components/item-list';
import { ItemMenu } from '@/components/item-menu';
import { PageHeader } from '@/components/page-header';
import { QueryState } from '@/components/query-state';
import { api } from '@/lib/api';

export default function WorkspacePage({ params }: PageProps<'/app/workspaces/[workspaceId]'>) {
  const { workspaceId } = use(params);
  const queryClient = useQueryClient();
  const queryKey = ['workspace', workspaceId];
  const workspace = useQuery({ queryKey, queryFn: () => api.getWorkspace(workspaceId) });
  const refresh = () => queryClient.invalidateQueries({ queryKey });

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-7 px-5 py-8 sm:px-8 sm:py-10">
      <QueryState query={workspace}>
        {({ name, bases }) => (
          <>
            <PageHeader title={name} path={[{ href: '/app', name: 'Workspaces' }]}>
              <CreateButton
                kind="base"
                onCreate={(baseName) => api.createBase(workspaceId, baseName).then(refresh)}
              />
            </PageHeader>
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
