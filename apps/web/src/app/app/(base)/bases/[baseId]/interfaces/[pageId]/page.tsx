'use client';

import { useQuery } from '@tanstack/react-query';
import { use } from 'react';
import { BaseShell } from '@/components/base-shell';
import { InterfaceEditor } from '@/components/interfaces/interface-editor';
import { NotFound, QueryState } from '@/components/query-state';
import { api } from '@/lib/api';

export default function EditorPage({
  params,
}: PageProps<'/app/bases/[baseId]/interfaces/[pageId]'>) {
  const { baseId, pageId } = use(params);
  const base = useQuery({ queryKey: ['base', baseId], queryFn: () => api.getBase(baseId) });
  const interfaces = useQuery({
    queryKey: ['interfaces', baseId],
    queryFn: () => api.listInterfaces(baseId),
  });
  const page = useQuery({ queryKey: ['page', pageId], queryFn: () => api.getPage(pageId) });

  return (
    <BaseShell baseId={baseId} tab="interfaces">
      <QueryState query={base}>
        {({ tables }) => (
          <QueryState query={interfaces}>
            {(items) => (
              <QueryState query={page}>
                {(detail) => {
                  const item = items.find(({ id }) => id === detail.interfaceId);
                  // Right after it was deleted, this page is about to be left.
                  if (!item) return interfaces.isFetching ? null : <NotFound />;
                  return (
                    <InterfaceEditor
                      key={detail.id}
                      baseId={baseId}
                      tables={tables}
                      interfaces={items}
                      item={item}
                      page={detail}
                    />
                  );
                }}
              </QueryState>
            )}
          </QueryState>
        )}
      </QueryState>
    </BaseShell>
  );
}
