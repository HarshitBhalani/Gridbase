'use client';

import { can, type HomeBase } from '@gridbase/shared';
import { LayoutGrid, List, Star } from 'lucide-react';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { ItemMenu } from '@/components/item-menu';
import { Tile } from '@/components/tile';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { baseLink, useBases, useWorkspaces } from '@/lib/bases';
import { cn } from '@/lib/utils';

const STEPS = [
  ['year', 31_536_000],
  ['month', 2_592_000],
  ['week', 604_800],
  ['day', 86_400],
  ['hour', 3_600],
  ['minute', 60],
] as const;
const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });

function opened({ openedAt }: HomeBase, now: number) {
  if (!openedAt) return 'Not opened yet';
  const seconds = (now - Date.parse(openedAt)) / 1000;
  const step = STEPS.find(([, size]) => seconds >= size);
  return step
    ? `Opened ${relative.format(-Math.floor(seconds / step[1]), step[0])}`
    : 'Opened just now';
}

const LAYOUT_KEY = 'gridbase.home';

interface BaseListProps {
  bases: HomeBase[];
  /** When the bases were loaded. */
  now: number;
  empty: string;
  /** Stands across from the layout buttons. */
  children?: ReactNode;
}

export function BaseList({ bases, now, empty, children }: BaseListProps) {
  // Only drawn after login, so never on the server.
  const [layout, setLayout] = useState(() =>
    localStorage.getItem(LAYOUT_KEY) === 'list' ? 'list' : 'grid',
  );
  function choose(next: 'grid' | 'list') {
    setLayout(next);
    localStorage.setItem(LAYOUT_KEY, next);
  }
  const toggle = (value: 'grid' | 'list', label: string, icon: ReactNode) => (
    <Button
      variant={layout === value ? 'secondary' : 'ghost'}
      size="icon"
      aria-label={label}
      title={label}
      aria-pressed={layout === value}
      onClick={() => choose(value)}
    >
      {icon}
    </Button>
  );
  const Item = layout === 'grid' ? BaseCard : BaseRow;

  return (
    <section aria-label="Bases" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-4">
        {children ?? <h2 className="text-sm text-muted-foreground">Bases</h2>}
        <div className="flex gap-1">
          {toggle('list', 'Show as a list', <List />)}
          {toggle('grid', 'Show as cards', <LayoutGrid />)}
        </div>
      </div>
      {bases.length === 0 ? (
        <p className="rounded-xl border border-dashed px-6 py-14 text-center text-muted-foreground">
          {empty}
        </p>
      ) : (
        <ul
          className={
            layout === 'grid'
              ? 'grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4'
              : 'divide-y rounded-xl border bg-card'
          }
        >
          {bases.map((base) => (
            <Item key={base.id} base={base} opened={opened(base, now)} />
          ))}
        </ul>
      )}
    </section>
  );
}

interface ItemProps {
  base: HomeBase;
  opened: string;
}

/** The whole item can be clicked. */
const itemLink =
  'truncate font-medium outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:ring-3 focus-visible:after:ring-ring/50';

function BaseCard({ base, opened: text }: ItemProps) {
  return (
    <li className="group/base relative flex min-w-0 items-center gap-3.5 rounded-xl border bg-card p-4 transition-shadow hover:shadow-md dark:hover:bg-accent">
      <Tile id={base.id} name={base.name} />
      <div className="flex min-w-0 flex-1 flex-col">
        <Link href={baseLink(base)} className={itemLink}>
          {base.name}
        </Link>
        <span className="truncate text-xs text-muted-foreground">{text}</span>
      </div>
      <Actions base={base} />
    </li>
  );
}

function BaseRow({ base, opened: text }: ItemProps) {
  const { data: workspaces } = useWorkspaces();
  return (
    <li className="group/base relative flex min-w-0 items-center gap-3 px-3 py-2 hover:bg-accent">
      <Tile id={base.id} name={base.name} size="sm" />
      <Link href={baseLink(base)} className={cn(itemLink, 'min-w-0 flex-1 text-sm')}>
        {base.name}
      </Link>
      <span className="hidden w-44 truncate text-sm text-muted-foreground md:block">
        {workspaces?.find(({ id }) => id === base.workspaceId)?.name}
      </span>
      <span className="hidden w-40 truncate text-sm text-muted-foreground sm:block">{text}</span>
      <Actions base={base} />
    </li>
  );
}

function Actions({ base }: { base: HomeBase }) {
  const { refresh, star } = useBases();
  return (
    <div className="relative flex shrink-0">
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`Star ${base.name}`}
        aria-pressed={base.starred}
        className={cn(
          !base.starred &&
            'group-hover/base:opacity-100 focus-visible:opacity-100 pointer-fine:opacity-0',
        )}
        onClick={() => void star(base.id, !base.starred)}
      >
        <Star className={cn(base.starred && 'fill-amber-400 text-amber-500')} />
      </Button>
      <ItemMenu
        kind="base"
        name={base.name}
        canChange={can(base.role, 'build')}
        deleteWarning="All tables in it are deleted too."
        onRename={(name) => api.rename('bases', base.id, name).then(refresh)}
        onDelete={() => api.remove('bases', base.id).then(refresh)}
      />
    </div>
  );
}
