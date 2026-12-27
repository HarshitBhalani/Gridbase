'use client';

import { can } from '@gridbase/shared';
import { useQuery } from '@tanstack/react-query';
import { ClipboardList } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { use, useEffect, useState } from 'react';
import { BaseShell } from '@/components/base-shell';
import { FormList } from '@/components/built-list';
import { formPath, NewFormDialog } from '@/components/forms/new-form-dialog';
import { NothingYet } from '@/components/nothing-yet';
import { QueryState } from '@/components/query-state';
import { api } from '@/lib/api';
import { baseQuery } from '@/lib/tables';

/** Goes on to the first form. Only a base without forms stays here, and who cannot change them. */
export default function FormsPage({ params }: PageProps<'/app/bases/[baseId]/forms'>) {
  const { baseId } = use(params);
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  const base = useQuery(baseQuery(baseId));
  const forms = useQuery({ queryKey: ['forms', baseId], queryFn: () => api.listForms(baseId) });
  const canBuild = can(base.data?.role, 'build');
  const first = forms.data?.[0]?.id;

  useEffect(() => {
    if (first && canBuild && !creating) router.replace(formPath(baseId, first));
  }, [baseId, canBuild, creating, first, router]);

  return (
    <BaseShell baseId={baseId} tab="forms">
      <QueryState query={base}>
        {({ tables }) => (
          <QueryState query={forms}>
            {(all) => {
              if (!canBuild) return <FormList forms={all} tables={tables} />;
              return (
                !first && (
                  <>
                    <NothingYet
                      icon={ClipboardList}
                      title="Let others fill your tables"
                      text="Send a link to a form. Each answer becomes a record, and nobody needs an account for it."
                      createLabel="Create a form"
                      onCreate={() => setCreating(true)}
                      hasTable={tables.length > 0}
                    />
                    {tables.length > 0 && (
                      <NewFormDialog
                        open={creating}
                        onOpenChange={setCreating}
                        baseId={baseId}
                        tables={tables}
                      />
                    )}
                  </>
                )
              );
            }}
          </QueryState>
        )}
      </QueryState>
    </BaseShell>
  );
}
