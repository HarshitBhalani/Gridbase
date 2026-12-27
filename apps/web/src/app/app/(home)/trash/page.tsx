'use client';

import { TRASH_DAYS } from '@gridbase/shared';
import { useQuery } from '@tanstack/react-query';
import { PageHeader } from '@/components/page-header';
import { QueryState } from '@/components/query-state';
import { TrashList } from '@/components/trash/trash-list';
import { api } from '@/lib/api';

export default function TrashPage() {
  const query = useQuery({ queryKey: ['trash'], queryFn: api.listTrashedBases, staleTime: 0 });
  return (
    <>
      <PageHeader title="Trash" />
      <QueryState query={query}>
        {(bases) => (
          <TrashList
            entries={bases.map(({ id, workspace, ...base }) => ({
              ...base,
              place: workspace,
              item: { kind: 'base', id },
              href: `/app/bases/${id}`,
            }))}
            now={query.dataUpdatedAt}
            empty={`Bases that you delete can be brought back from here for ${TRASH_DAYS} days.`}
          />
        )}
      </QueryState>
    </>
  );
}
