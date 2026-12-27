'use client';

import { can } from '@gridbase/shared';
import { useQuery } from '@tanstack/react-query';
import { use } from 'react';
import { BaseShell } from '@/components/base-shell';
import { FormList } from '@/components/built-list';
import { FormEditor } from '@/components/forms/form-editor';
import { NotFound, QueryState } from '@/components/query-state';
import { api } from '@/lib/api';
import { baseQuery } from '@/lib/tables';

export default function FormPage({ params }: PageProps<'/app/bases/[baseId]/forms/[formId]'>) {
  const { baseId, formId } = use(params);
  const base = useQuery(baseQuery(baseId));
  const forms = useQuery({ queryKey: ['forms', baseId], queryFn: () => api.listForms(baseId) });

  return (
    <BaseShell baseId={baseId} tab="forms">
      <QueryState query={base}>
        {({ tables, role }) => (
          <QueryState query={forms}>
            {(all) => {
              if (!can(role, 'build')) return <FormList forms={all} tables={tables} />;
              const form = all.find(({ id }) => id === formId);
              // Right after it was deleted, this page is about to be left.
              if (!form) return forms.isFetching ? null : <NotFound />;
              return (
                <FormEditor key={formId} baseId={baseId} tables={tables} forms={all} form={form} />
              );
            }}
          </QueryState>
        )}
      </QueryState>
    </BaseShell>
  );
}
