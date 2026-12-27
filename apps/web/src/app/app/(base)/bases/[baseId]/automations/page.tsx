'use client';

import { can } from '@gridbase/shared';
import { useQuery } from '@tanstack/react-query';
import { Zap } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { use, useEffect, useState } from 'react';
import {
  automationPath,
  NewAutomationDialog,
} from '@/components/automations/new-automation-dialog';
import { BaseShell } from '@/components/base-shell';
import { BuiltList } from '@/components/built-list';
import { NothingYet } from '@/components/nothing-yet';
import { QueryState } from '@/components/query-state';
import { api } from '@/lib/api';
import { baseQuery } from '@/lib/tables';

/** Goes on to the first automation. Only a base without automations stays here. */
export default function AutomationsPage({ params }: PageProps<'/app/bases/[baseId]/automations'>) {
  const { baseId } = use(params);
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  const base = useQuery(baseQuery(baseId));
  const automations = useQuery({
    queryKey: ['automations', baseId],
    queryFn: () => api.listAutomations(baseId),
  });
  const first = automations.data?.[0]?.id;

  useEffect(() => {
    if (first && !creating) router.replace(automationPath(baseId, first));
  }, [baseId, creating, first, router]);

  return (
    <BaseShell baseId={baseId} tab="automations">
      <QueryState query={base}>
        {({ tables, role }) => (
          <QueryState query={automations}>
            {() => {
              if (first) return null;
              if (!can(role, 'build')) {
                return (
                  <BuiltList
                    title="Automations"
                    text="No automations yet. Owners and creators can make one."
                  />
                );
              }
              return (
                <>
                  <NothingYet
                    icon={Zap}
                    title="Tell your other programs what happens"
                    text="When a record is added, changed or deleted, Gridbase sends it to an address that you choose."
                    createLabel="Create an automation"
                    onCreate={() => setCreating(true)}
                    hasTable={tables.length > 0}
                  />
                  {tables.length > 0 && (
                    <NewAutomationDialog
                      open={creating}
                      onOpenChange={setCreating}
                      baseId={baseId}
                      tables={tables}
                    />
                  )}
                </>
              );
            }}
          </QueryState>
        )}
      </QueryState>
    </BaseShell>
  );
}
