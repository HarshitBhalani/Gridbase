'use client';

import { can } from '@gridbase/shared';
import { useQuery } from '@tanstack/react-query';
import { use } from 'react';
import { AutomationEditor } from '@/components/automations/automation-editor';
import { BaseShell } from '@/components/base-shell';
import { NotFound, QueryState } from '@/components/query-state';
import { api } from '@/lib/api';
import { baseQuery } from '@/lib/tables';

export default function AutomationPage({
  params,
}: PageProps<'/app/bases/[baseId]/automations/[automationId]'>) {
  const { baseId, automationId } = use(params);
  const base = useQuery(baseQuery(baseId));
  const automations = useQuery({
    queryKey: ['automations', baseId],
    queryFn: () => api.listAutomations(baseId),
    // It can be turned off by itself.
    refetchInterval: 30_000,
  });

  return (
    <BaseShell baseId={baseId} tab="automations">
      <QueryState query={base}>
        {({ tables, role }) => (
          <QueryState query={automations}>
            {(all) => {
              const automation = all.find(({ id }) => id === automationId);
              // Right after it was deleted, this page is about to be left.
              if (!automation) return automations.isFetching ? null : <NotFound />;
              return (
                <AutomationEditor
                  key={automationId}
                  baseId={baseId}
                  tables={tables}
                  automations={all}
                  automation={automation}
                  canChange={can(role, 'build')}
                />
              );
            }}
          </QueryState>
        )}
      </QueryState>
    </BaseShell>
  );
}
