'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CreateButton } from '@/components/create-button';
import { ItemList } from '@/components/item-list';
import { ItemMenu } from '@/components/item-menu';
import { QueryState } from '@/components/query-state';
import { api } from '@/lib/api';

export default function WorkspacesPage() {
  const queryClient = useQueryClient();
  const workspaces = useQuery({ queryKey: ['workspaces'], queryFn: api.listWorkspaces });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['workspaces'] });

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-6 py-10">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">Workspaces</h1>
        <CreateButton
          kind="workspace"
          onCreate={(name) => api.createWorkspace(name).then(refresh)}
        />
      </div>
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
