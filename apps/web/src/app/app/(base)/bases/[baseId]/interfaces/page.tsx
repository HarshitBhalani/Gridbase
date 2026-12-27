'use client';

import { can } from '@gridbase/shared';
import { useQuery } from '@tanstack/react-query';
import { LayoutDashboard } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { use, useEffect, useState } from 'react';
import { BaseShell } from '@/components/base-shell';
import { InterfaceList } from '@/components/built-list';
import { editorPath, NewPageDialog } from '@/components/interfaces/new-page-dialog';
import { PagesSidebar } from '@/components/interfaces/pages-sidebar';
import { QueryState } from '@/components/query-state';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { baseQuery } from '@/lib/tables';

/** Goes on to the first page. Only a base without pages stays here, and who cannot change them. */
export default function InterfacesPage({ params }: PageProps<'/app/bases/[baseId]/interfaces'>) {
  const { baseId } = use(params);
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  const base = useQuery(baseQuery(baseId));
  const interfaces = useQuery({
    queryKey: ['interfaces', baseId],
    queryFn: () => api.listInterfaces(baseId),
  });
  const canBuild = can(base.data?.role, 'build');
  const first = interfaces.data?.flatMap(({ pages }) => pages)[0]?.id;

  useEffect(() => {
    if (first && canBuild && !creating) router.replace(editorPath(baseId, first));
  }, [baseId, canBuild, creating, first, router]);

  return (
    <BaseShell baseId={baseId} tab="interfaces">
      <QueryState query={base}>
        {({ tables }) => (
          <QueryState query={interfaces}>
            {(items) => {
              if (!canBuild) return <InterfaceList interfaces={items} />;
              return (
                !first && (
                  <div className="flex min-h-0 flex-1">
                    {items.length > 0 && (
                      <PagesSidebar baseId={baseId} tables={tables} interfaces={items} pageId="" />
                    )}
                    <div className="grid flex-1 place-items-center overflow-y-auto bg-muted/60 p-6">
                      <div className="flex max-w-md flex-col items-center gap-3 text-center">
                        <LayoutDashboard className="size-8 text-muted-foreground" />
                        <h1 className="text-xl font-semibold tracking-tight">
                          Show others only what they need
                        </h1>
                        <p className="text-muted-foreground">
                          An interface has pages with numbers, charts and lists from your tables.
                          Build it, publish it, and share it with a link.
                        </p>
                        <Button className="mt-2" size="lg" onClick={() => setCreating(true)}>
                          Create an interface
                        </Button>
                      </div>
                    </div>
                    <NewPageDialog
                      open={creating}
                      onOpenChange={setCreating}
                      baseId={baseId}
                      tables={tables}
                      interfaceId={undefined}
                    />
                  </div>
                )
              );
            }}
          </QueryState>
        )}
      </QueryState>
    </BaseShell>
  );
}
