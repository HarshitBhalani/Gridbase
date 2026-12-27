'use client';

import { can } from '@gridbase/shared';
import { useQuery } from '@tanstack/react-query';
import { use } from 'react';
import { BaseShell } from '@/components/base-shell';
import { InterfaceList } from '@/components/built-list';
import { InterfaceEditor } from '@/components/interfaces/interface-editor';
import { NotFound, QueryState } from '@/components/query-state';
import { api } from '@/lib/api';
import { baseQuery } from '@/lib/tables';

export default function EditorPage({
  params,
}: PageProps<'/app/bases/[baseId]/interfaces/[pageId]'>) {
  const { baseId, pageId } = use(params);
  const base = useQuery(baseQuery(baseId));
  const interfaces = useQuery({
    queryKey: ['interfaces', baseId],
    queryFn: () => api.listInterfaces(baseId),
  });
  const page = useQuery({ queryKey: ['page', pageId], queryFn: () => api.getPage(pageId) });

  return (
    <BaseShell baseId={baseId} tab="interfaces">
      <QueryState query={base}>
        {({ tables, role }) => (
          <QueryState query={interfaces}>
            {(items) => {
              if (!can(role, 'build')) return <InterfaceList interfaces={items} />;
              return (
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
              );
            }}
          </QueryState>
        )}
      </QueryState>
    </BaseShell>
  );
}
