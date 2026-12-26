'use client';

import { useQuery } from '@tanstack/react-query';
import { ClipboardList } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { use, useEffect, useState } from 'react';
import { BaseShell } from '@/components/base-shell';
import { formPath, NewFormDialog } from '@/components/forms/new-form-dialog';
import { QueryState } from '@/components/query-state';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';

/** Goes on to the first form. Only a base without forms stays here. */
export default function FormsPage({ params }: PageProps<'/app/bases/[baseId]/forms'>) {
  const { baseId } = use(params);
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  const base = useQuery({ queryKey: ['base', baseId], queryFn: () => api.getBase(baseId) });
  const forms = useQuery({ queryKey: ['forms', baseId], queryFn: () => api.listForms(baseId) });
  const first = forms.data?.[0]?.id;

  useEffect(() => {
    if (first && !creating) router.replace(formPath(baseId, first));
  }, [baseId, creating, first, router]);

  return (
    <BaseShell baseId={baseId} tab="forms">
      <QueryState query={base}>
        {({ tables }) => (
          <QueryState query={forms}>
            {() =>
              !first && (
                <div className="grid flex-1 place-items-center overflow-y-auto bg-muted/60 p-6">
                  <div className="flex max-w-md flex-col items-center gap-3 text-center">
                    <ClipboardList className="size-8 text-muted-foreground" />
                    <h1 className="text-xl font-semibold tracking-tight">
                      Let others fill your tables
                    </h1>
                    <p className="text-muted-foreground">
                      Send a link to a form. Each answer becomes a record, and nobody needs an
                      account for it.
                    </p>
                    <Button
                      className="mt-2"
                      size="lg"
                      disabled={tables.length === 0}
                      onClick={() => setCreating(true)}
                    >
                      Create a form
                    </Button>
                    {tables.length === 0 && (
                      <p className="text-sm text-muted-foreground">This needs a table first.</p>
                    )}
                  </div>
                  {tables.length > 0 && (
                    <NewFormDialog
                      open={creating}
                      onOpenChange={setCreating}
                      baseId={baseId}
                      tables={tables}
                    />
                  )}
                </div>
              )
            }
          </QueryState>
        )}
      </QueryState>
    </BaseShell>
  );
}
