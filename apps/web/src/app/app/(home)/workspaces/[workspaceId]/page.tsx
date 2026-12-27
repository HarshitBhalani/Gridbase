'use client';

import { can } from '@gridbase/shared';
import { useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { use } from 'react';
import { AiDialog } from '@/components/ai/ai-dialog';
import { BaseList } from '@/components/home/base-list';
import { useNewBase } from '@/components/home/new-base';
import { ItemMenu } from '@/components/item-menu';
import { PageHeader } from '@/components/page-header';
import { NotFound, QueryState } from '@/components/query-state';
import { TeamDialog } from '@/components/team-dialog';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { useBases, useWorkspaces } from '@/lib/bases';

export default function WorkspacePage({ params }: PageProps<'/app/workspaces/[workspaceId]'>) {
  const { workspaceId } = use(params);
  const router = useRouter();
  const queryClient = useQueryClient();
  const openNewBase = useNewBase();
  const workspaces = useWorkspaces();
  const { query, refresh } = useBases();
  const refreshNames = () => queryClient.invalidateQueries({ queryKey: ['workspaces'] });

  return (
    <QueryState query={workspaces}>
      {(all) => {
        const workspace = all.find(({ id }) => id === workspaceId);
        if (!workspace) return <NotFound />;
        const { role } = workspace;
        return (
          <>
            <PageHeader
              title={workspace.name}
              menu={
                can(role, 'manage') && (
                  <ItemMenu
                    chevron
                    kind="workspace"
                    name={workspace.name}
                    deleteWarning="All bases and tables in it are deleted too."
                    onRename={(name) =>
                      api.rename('workspaces', workspaceId, name).then(refreshNames)
                    }
                    onDelete={async () => {
                      await api.remove('workspaces', workspaceId);
                      router.replace('/app');
                      void refresh();
                      void refreshNames();
                    }}
                  />
                )
              }
            >
              <TeamDialog workspaceId={workspaceId} />
              {can(role, 'edit') && <AiDialog workspaceId={workspaceId} />}
              {can(role, 'build') && (
                <Button onClick={() => openNewBase({ workspaceId })}>
                  <Plus />
                  New base
                </Button>
              )}
            </PageHeader>
            <QueryState query={query}>
              {(bases) => (
                <BaseList
                  bases={bases.filter((base) => base.workspaceId === workspaceId)}
                  now={query.dataUpdatedAt}
                  empty="No bases yet. A base holds related tables, such as a CRM."
                />
              )}
            </QueryState>
          </>
        );
      }}
    </QueryState>
  );
}
