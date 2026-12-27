'use client';

import { can } from '@gridbase/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { use, type ReactNode } from 'react';
import { Activity } from '@/components/api-access/activity';
import { KeyList } from '@/components/api-access/key-list';
import { NewKeyButton } from '@/components/api-access/new-key-dialog';
import { BaseShell } from '@/components/base-shell';
import { CopyButton } from '@/components/copy-button';
import { PageHeader } from '@/components/page-header';
import { QueryState } from '@/components/query-state';
import { api } from '@/lib/api';
import { baseQuery } from '@/lib/tables';

export default function ApiPage({ params }: PageProps<'/app/bases/[baseId]/api'>) {
  const { baseId } = use(params);
  const base = useQuery(baseQuery(baseId));
  return (
    <BaseShell baseId={baseId} tab="api">
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-9 px-5 py-8 sm:px-8 sm:py-10">
          <QueryState query={base}>
            {({ tables, role }) => {
              const start = <GettingStarted baseId={baseId} tableId={tables[0]?.id} />;
              if (can(role, 'manage')) return <Access baseId={baseId}>{start}</Access>;
              return (
                <>
                  <PageHeader title="API" />
                  {start}
                  <p className="text-muted-foreground">
                    This needs a key. Only an owner of the workspace can make one.
                  </p>
                </>
              );
            }}
          </QueryState>
        </div>
      </div>
    </BaseShell>
  );
}

/** Only owners make keys, and see what was done with them. */
function Access({ baseId, children }: { baseId: string; children: ReactNode }) {
  const queryClient = useQueryClient();
  const queryKey = ['api-access', baseId];
  const access = useQuery({
    queryKey,
    queryFn: async () => {
      const [keys, activity] = await Promise.all([
        api.listApiKeys(baseId),
        api.getApiActivity(baseId),
      ]);
      return { keys, activity };
    },
    staleTime: 0,
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey });

  return (
    <QueryState query={access}>
      {({ keys, activity }) => (
        <>
          <PageHeader title="API">
            <NewKeyButton
              onCreate={async (input) => {
                const key = await api.createApiKey(baseId, input);
                void refresh();
                return key;
              }}
            />
          </PageHeader>
          {children}
          <section className="flex flex-col gap-3">
            <h2 className="text-lg font-semibold">Keys</h2>
            <KeyList
              keys={keys}
              now={access.dataUpdatedAt}
              onRevoke={(id) => api.revokeApiKey(id).then(refresh)}
            />
          </section>
          <Activity activity={activity} keys={keys} onRefresh={refresh} />
        </>
      )}
    </QueryState>
  );
}

function GettingStarted({ baseId, tableId }: { baseId: string; tableId: string | undefined }) {
  const path = `/api/v1/bases/${baseId}${tableId ? `/tables/${tableId}/records` : ''}`;
  const example = `curl "${window.location.origin}${path}" \\\n  -H "Authorization: Bearer $API_KEY"`;
  return (
    <section className="flex flex-col gap-3">
      <p>
        Read and change the records of this base from your own app.{' '}
        <a href="/api/v1/docs" target="_blank" className="underline underline-offset-4">
          Open the API reference
        </a>
      </p>
      <div className="flex items-center gap-3 text-sm">
        <span>
          Base ID: <code>{baseId}</code>
        </span>
        <CopyButton text={baseId} label="Copy base ID" />
      </div>
      <div className="flex items-start gap-3 rounded-xl border bg-muted p-4">
        <pre className="min-w-0 flex-1 overflow-x-auto text-xs leading-5">{example}</pre>
        <CopyButton text={example} label="Copy example" />
      </div>
    </section>
  );
}
