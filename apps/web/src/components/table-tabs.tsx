'use client';

import type { TableSummary } from '@gridbase/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { CreateButton } from '@/components/create-button';
import { Tile } from '@/components/tile';
import { buttonVariants } from '@/components/ui/button';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';

/** The base of a table, and the other tables in it. */
export function TableTabs({ baseId, table }: { baseId: string; table: TableSummary }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { data: base } = useQuery({
    queryKey: ['base', baseId],
    queryFn: () => api.getBase(baseId),
  });

  async function createTable(name: string) {
    const created = await api.createTable(baseId, name);
    void queryClient.invalidateQueries({ queryKey: ['base', baseId] });
    router.push(`/app/tables/${created.id}`);
  }

  return (
    <div className="flex h-12 shrink-0 items-center gap-3 border-b bg-muted px-4">
      <Link
        href={`/app/bases/${baseId}`}
        className="flex shrink-0 items-center gap-2 text-sm font-semibold underline-offset-4 hover:underline"
      >
        <Tile id={baseId} name={base?.name ?? ''} size="sm" />
        <span className="max-w-40 truncate">{base?.name ?? 'Base'}</span>
      </Link>
      <nav
        aria-label="Tables"
        className="flex min-w-0 grow items-end gap-1 self-stretch overflow-x-auto pt-2"
      >
        {(base?.tables ?? [table]).map(({ id, name }) => (
          <Link
            key={id}
            href={`/app/tables/${id}`}
            aria-current={id === table.id ? 'page' : undefined}
            className={cn(
              'flex h-full max-w-52 shrink-0 items-center rounded-t-lg border border-b-0 border-transparent px-3.5 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset',
              id === table.id
                ? 'border-border bg-background font-medium'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <span className="truncate">{name}</span>
          </Link>
        ))}
        <span className="grid h-full shrink-0 place-items-center">
          <CreateButton kind="table" compact onCreate={createTable} />
        </span>
      </nav>
      <Link
        href={`/app/bases/${baseId}/api`}
        className={buttonVariants({ variant: 'outline', size: 'sm' })}
      >
        API
      </Link>
    </div>
  );
}
