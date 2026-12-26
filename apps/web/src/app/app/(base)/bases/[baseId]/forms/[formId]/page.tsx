'use client';

import { useQuery } from '@tanstack/react-query';
import { use } from 'react';
import { BaseShell } from '@/components/base-shell';
import { FormEditor } from '@/components/forms/form-editor';
import { NotFound, QueryState } from '@/components/query-state';
import { api } from '@/lib/api';

export default function FormPage({ params }: PageProps<'/app/bases/[baseId]/forms/[formId]'>) {
  const { baseId, formId } = use(params);
  const base = useQuery({ queryKey: ['base', baseId], queryFn: () => api.getBase(baseId) });
  const forms = useQuery({ queryKey: ['forms', baseId], queryFn: () => api.listForms(baseId) });

  return (
    <BaseShell baseId={baseId} tab="forms">
      <QueryState query={base}>
        {({ tables }) => (
          <QueryState query={forms}>
            {(all) => {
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
