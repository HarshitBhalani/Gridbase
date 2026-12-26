'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CreateButton } from '@/components/create-button';
import { ItemList } from '@/components/item-list';
import { ItemMenu } from '@/components/item-menu';
import { PageHeader } from '@/components/page-header';
import { QueryState } from '@/components/query-state';
import { api } from '@/lib/api';

export default function WorkspacesPage() {
  const queryClient = useQueryClient();
  const workspaces = useQuery({ queryKey: ['workspaces'], queryFn: api.listWorkspaces });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['workspaces'] });

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-7 px-5 py-8 sm:px-8 sm:py-10">
      <PageHeader title="Workspaces">
        <CreateButton
          kind="workspace"
          onCreate={(name) => api.createWorkspace(name).then(refresh)}
        />
      </PageHeader>
      <QueryState query={workspaces}>
        {(items) => (
          <ItemList
            items={items}
            empty="No workspaces yet. Create one to start adding bases."
            href={(item) => `/app/workspaces/${item.id}`}
            menu={(item) =>
              item.role === 'OWNER' && (
                <ItemMenu
                  kind="workspace"
                  name={item.name}
                  deleteWarning="All bases and tables in it are deleted too."
                  onRename={(name) => api.rename('workspaces', item.id, name).then(refresh)}
                  onDelete={() => api.remove('workspaces', item.id).then(refresh)}
                />
              )
            }
          />
        )}
      </QueryState>
    </main>
  );
}
