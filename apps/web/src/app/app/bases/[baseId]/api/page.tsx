'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { use } from 'react';
import { Activity } from '@/components/api-access/activity';
import { KeyList } from '@/components/api-access/key-list';
import { NewKeyButton } from '@/components/api-access/new-key-dialog';
import { CopyButton } from '@/components/copy-button';
import { QueryState } from '@/components/query-state';
import { api } from '@/lib/api';

export default function ApiPage({ params }: PageProps<'/app/bases/[baseId]/api'>) {
  const { baseId } = use(params);
  const queryClient = useQueryClient();
  const base = useQuery({ queryKey: ['base', baseId], queryFn: () => api.getBase(baseId) });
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
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-6 py-10">
      <QueryState query={base}>
        {({ name, tables }) => (
          <QueryState query={access}>
            {({ keys, activity }) => (
              <>
                <div className="flex items-end justify-between gap-4">
                  <div className="min-w-0">
                    <Link
                      href={`/app/bases/${baseId}`}
                      className="text-sm text-muted-foreground underline-offset-4 hover:underline"
                    >
                      Back to base
                    </Link>
                    <h1 className="truncate text-2xl font-semibold tracking-tight">{name} API</h1>
                  </div>
                  <NewKeyButton
                    onCreate={async (input) => {
                      const key = await api.createApiKey(baseId, input);
                      void refresh();
                      return key;
                    }}
                  />
                </div>
                <GettingStarted baseId={baseId} tableId={tables[0]?.id} />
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
        )}
      </QueryState>
    </main>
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
      <div className="flex items-start gap-3 rounded-lg border bg-muted p-3">
        <pre className="min-w-0 flex-1 overflow-x-auto text-xs leading-5">{example}</pre>
        <CopyButton text={example} label="Copy example" />
      </div>
    </section>
  );
}
