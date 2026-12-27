'use client';

import { can, type BaseDetail, type TableSummary } from '@gridbase/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FileSpreadsheet, Plus, Star, Table2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { AccountMenu } from '@/components/account';
import { BackupDialog } from '@/components/backup-dialog';
import { BLANK, createFrom } from '@/components/home/templates';
import { ItemMenu } from '@/components/item-menu';
import { Logo } from '@/components/logo';
import { NameDialog } from '@/components/name-dialog';
import { TeamDialog } from '@/components/team-dialog';
import { Tile } from '@/components/tile';
import { BaseTrashDialog } from '@/components/trash/base-trash';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { api } from '@/lib/api';
import { baseLink, useBases } from '@/lib/bases';
import { baseQuery } from '@/lib/tables';
import { tintOf } from '@/lib/tints';
import { cn } from '@/lib/utils';

interface BaseShellProps {
  baseId: string;
  tab: 'data' | 'interfaces' | 'forms' | 'automations' | 'api';
  children: ReactNode;
}

/** The name of a base and its parts, above everything that belongs to it. */
export function BaseShell({ baseId, tab, children }: BaseShellProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { data: base } = useQuery(baseQuery(baseId));
  const { query, refresh, star } = useBases();
  const starred = query.data?.find(({ id }) => id === baseId)?.starred ?? false;
  const name = base?.name ?? '';
  const [dialog, setDialog] = useState<'trash' | 'backup'>();
  const close = (open: boolean) => !open && setDialog(undefined);

  useEffect(() => {
    // Only for the order of the bases on the home page, so a failure does not matter.
    api
      .markBase(baseId, { opened: true })
      .then(() => queryClient.invalidateQueries({ queryKey: ['bases'] }))
      .catch(() => {});
  }, [baseId, queryClient]);

  const part = (value: BaseShellProps['tab'], label: string, href: string) => (
    <Link
      href={href}
      aria-current={tab === value ? 'page' : undefined}
      className={cn(
        'flex shrink-0 items-center border-b-2 px-1 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset',
        tab === value
          ? 'border-foreground font-medium'
          : 'border-transparent text-muted-foreground hover:text-foreground',
      )}
    >
      {label}
    </Link>
  );

  return (
    <main className="flex min-w-0 flex-1 flex-col">
      {/* On phones the parts have a line of their own, so the name stays readable. */}
      <header className="flex shrink-0 flex-wrap items-center gap-x-3 border-b px-3 sm:h-13 sm:flex-nowrap">
        <div className="flex h-12 min-w-0 flex-1 items-center gap-2 sm:h-auto">
          <Link href="/app" aria-label="Home" className="mr-1 sm:hidden">
            <Logo />
          </Link>
          <span className="hidden sm:block">
            <Tile id={baseId} name={name} size="sm" />
          </span>
          <span className="truncate font-semibold tracking-tight">{name}</span>
          {base && (
            <ItemMenu
              chevron
              kind="base"
              name={name}
              canChange={can(base.role, 'build')}
              deleteWarning="All tables in it are deleted too."
              actions={[
                ...(can(base.role, 'edit')
                  ? [{ label: 'Trash', onSelect: () => setDialog('trash') }]
                  : []),
                ...(can(base.role, 'build')
                  ? [{ label: 'Download a backup', onSelect: () => setDialog('backup') }]
                  : []),
              ]}
              onRename={async (next) => {
                await api.rename('bases', baseId, next);
                void queryClient.invalidateQueries({ queryKey: ['base', baseId] });
                void refresh();
              }}
              onDelete={async () => {
                await api.remove('bases', baseId);
                void refresh();
                router.replace('/app');
              }}
            />
          )}
        </div>
        <nav
          aria-label="Base"
          className="order-last flex h-9 w-full justify-between gap-2 overflow-x-auto sm:order-none sm:h-auto sm:w-auto sm:gap-5 sm:self-stretch"
        >
          {part('data', 'Data', base ? baseLink(base) : `/app/bases/${baseId}`)}
          {part('interfaces', 'Interfaces', `/app/bases/${baseId}/interfaces`)}
          {part('forms', 'Forms', `/app/bases/${baseId}/forms`)}
          {part('automations', 'Automations', `/app/bases/${baseId}/automations`)}
          {part('api', 'API', `/app/bases/${baseId}/api`)}
        </nav>
        <div className="flex items-center justify-end gap-1 sm:flex-1">
          {base && <TeamDialog workspaceId={base.workspaceId} small />}
          <Button
            variant="ghost"
            size="icon"
            aria-label="Star this base"
            title="Star this base"
            aria-pressed={starred}
            onClick={() => void star(baseId, !starred)}
          >
            <Star className={cn(starred && 'fill-amber-400 text-amber-500')} />
          </Button>
          <span className="sm:hidden">
            <AccountMenu />
          </span>
        </div>
      </header>
      <BaseTrashDialog baseId={baseId} open={dialog === 'trash'} onOpenChange={close} />
      {base && <BackupDialog base={base} open={dialog === 'backup'} onOpenChange={close} />}
      {children}
    </main>
  );
}

/** The tables of a base, in the colour of the base. */
export function TableTabs({ baseId, tableId }: { baseId: string; tableId?: string }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { data: base } = useQuery(baseQuery(baseId));
  const canBuild = can(base?.role, 'build');
  const { refresh } = useBases();
  const changed = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ['base', baseId] }),
      // Links to a table come and go with it.
      queryClient.invalidateQueries({ queryKey: ['table'] }),
      refresh(),
    ]);

  async function remove({ id }: TableSummary) {
    await api.remove('tables', id);
    // The page of the base goes on to the first table, so the old list must be gone before.
    const tables = base!.tables.filter((other) => other.id !== id);
    queryClient.setQueryData<BaseDetail>(['base', baseId], { ...base!, tables });
    router.replace(baseLink({ id: baseId, tables }));
    void changed();
  }

  return (
    <div className={cn('flex h-9 shrink-0 items-stretch pl-2', tintOf(baseId))}>
      <nav aria-label="Tables" className="flex min-w-0 items-stretch overflow-x-auto">
        {base?.tables.map((table) => {
          const { id, name } = table;
          const current = id === tableId;
          return (
            <div
              key={id}
              className={cn(
                'flex shrink-0 items-center rounded-t-md',
                current ? 'bg-background text-foreground' : 'hover:bg-foreground/5',
                current && canBuild && 'pr-1',
              )}
            >
              <Link
                href={`/app/tables/${id}`}
                aria-current={current ? 'page' : undefined}
                className={cn(
                  'flex h-full max-w-52 items-center rounded-t-md px-3 text-[0.8125rem] outline-none focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset',
                  current && 'font-semibold',
                  current && canBuild && 'pr-1',
                )}
              >
                <span className="truncate">{name}</span>
              </Link>
              {current && (
                <ItemMenu
                  chevron
                  kind="table"
                  name={name}
                  canChange={canBuild}
                  deleteWarning="All records in it are deleted too."
                  onRename={async (next) => {
                    await api.rename('tables', id, next);
                    await Promise.all([
                      changed(),
                      queryClient.invalidateQueries({ queryKey: ['table', id] }),
                    ]);
                  }}
                  onDelete={() => remove(table)}
                />
              )}
            </div>
          );
        })}
      </nav>
      {canBuild && (
        <AddTable baseId={baseId} onAdded={changed} labelled={base?.tables.length === 0} />
      )}
    </div>
  );
}

interface AddTableProps {
  baseId: string;
  onAdded: () => Promise<unknown>;
  labelled: boolean;
}

function AddTable({ baseId, onAdded, labelled }: AddTableProps) {
  const router = useRouter();
  const [naming, setNaming] = useState<'blank' | 'csv'>();

  async function create(name: string) {
    const id =
      naming === 'csv'
        ? (await api.createTable(baseId, name)).id
        : await createFrom(baseId, { ...BLANK, name });
    void onAdded();
    router.push(`/app/tables/${id}${naming === 'csv' ? '?import=1' : ''}`);
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              size="sm"
              className="mx-1 self-center hover:bg-foreground/5 aria-expanded:bg-foreground/5"
              aria-label="Add a table"
            />
          }
        >
          <Plus />
          <span className={cn(!labelled && 'hidden sm:inline')}>Add or import</span>
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-auto min-w-52">
          <DropdownMenuItem onClick={() => setNaming('blank')}>
            <Table2 />
            New table
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => setNaming('csv')}>
            <FileSpreadsheet />
            Import a CSV file
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <NameDialog
        open={naming !== undefined}
        onOpenChange={(open) => !open && setNaming(undefined)}
        title={naming === 'csv' ? 'New table from a CSV file' : 'New table'}
        submitLabel="Create table"
        onSubmit={create}
      />
    </>
  );
}
