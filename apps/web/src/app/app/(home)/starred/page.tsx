'use client';

import { BaseList } from '@/components/home/base-list';
import { PageHeader } from '@/components/page-header';
import { QueryState } from '@/components/query-state';
import { useBases } from '@/lib/bases';

export default function StarredPage() {
  const { query } = useBases();
  return (
    <>
      <PageHeader title="Starred" />
      <QueryState query={query}>
        {(bases) => (
          <BaseList
            bases={bases.filter(({ starred }) => starred)}
            now={query.dataUpdatedAt}
            empty="Nothing here yet. Use the star on a base to keep it close."
          />
        )}
      </QueryState>
    </>
  );
}
