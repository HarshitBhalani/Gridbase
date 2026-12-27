import {
  can,
  VIEW_TYPES,
  type SavedView,
  type TableWithViews,
  type ViewType,
} from '@gridbase/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  CalendarDays,
  ListPlus,
  Search,
  SquareKanban,
  Table2,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ItemMenu } from '@/components/item-menu';
import { NameDialog } from '@/components/name-dialog';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';
import { toDraft, toLayout, toView, type ViewDraft } from './view';

const types: Record<ViewType, { name: string; icon: LucideIcon; color: string }> = {
  grid: { name: 'Grid', icon: Table2, color: 'text-blue-600 dark:text-blue-400' },
  kanban: { name: 'Kanban', icon: SquareKanban, color: 'text-emerald-600 dark:text-emerald-400' },
  calendar: { name: 'Calendar', icon: CalendarDays, color: 'text-rose-600 dark:text-rose-400' },
};

export function ViewIcon({ type = 'grid' }: { type?: ViewType }) {
  const { icon: Icon, color } = types[type];
  return <Icon className={cn('size-4 shrink-0', color)} />;
}

interface UseViewsProps {
  table: TableWithViews;
  /** Undefined while all records are shown. */
  active: SavedView | undefined;
  draft: ViewDraft;
  onReset: (draft: ViewDraft) => void;
}

/** The saved views of a table. The address names the open one, so it survives a reload. */
export function useViews({ table, active, draft, onReset }: UseViewsProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  /** The type of the view that is being created. */
  const [naming, setNaming] = useState<ViewType>();
  const path = `/app/tables/${table.id}`;
  const { fields } = table;
  const view = toView(draft, fields);
  const layout = toLayout(draft, fields);
  const saved = toDraft(active);
  const changed =
    JSON.stringify([view, layout]) !==
    JSON.stringify([toView(saved, fields), toLayout(saved, fields)]);

  function setViews(change: (views: SavedView[]) => SavedView[]) {
    queryClient.setQueryData<TableWithViews>(
      ['table', table.id],
      (data) => data && { ...data, views: change(data.views) },
    );
  }
  const replace = (updated: SavedView) =>
    setViews((views) => views.map((other) => (other.id === updated.id ? updated : other)));

  const save = useMutation({
    mutationFn: async (id: string) => replace(await api.updateView(id, { view, layout })),
  });

  async function create(name: string) {
    const created = await api.createView(table.id, {
      name,
      view,
      layout: toLayout({ ...draft, layout: { ...layout, type: naming } }, fields),
    });
    setViews((views) => [...views, created]);
    router.push(`${path}?view=${created.id}`);
  }

  async function remove({ id }: SavedView) {
    await api.remove('views', id);
    if (id === active?.id) router.replace(path);
    setViews((views) => views.filter((other) => other.id !== id));
  }

  return {
    table,
    canSave: can(table.role, 'edit'),
    active,
    path,
    type: layout.type ?? ('grid' as const),
    changed,
    save,
    create,
    remove,
    rename: async (id: string, name: string) => replace(await api.updateView(id, { name })),
    reset: () => onReset(saved),
    naming,
    setNaming,
  };
}
type Views = ReturnType<typeof useViews>;

/** Shown while the open view differs from what is saved. */
export function ViewChanges({ views }: { views: Views }) {
  const { canSave, active, type, changed, save, reset, naming, setNaming, create } = views;
  return (
    <>
      {changed && (
        <div className="flex items-center gap-1">
          {canSave && active && (
            <Button
              variant="outline"
              size="sm"
              disabled={save.isPending}
              onClick={() => save.mutate(active.id)}
            >
              Save changes
            </Button>
          )}
          {canSave && (
            <Button variant="outline" size="sm" onClick={() => setNaming(type)}>
              Save as new view
            </Button>
          )}
          <Button variant="ghost" size="sm" onClick={reset}>
            Reset
          </Button>
        </div>
      )}
      {save.error && (
        <p role="alert" className="text-sm text-destructive">
          Not saved. {save.error.message}
        </p>
      )}
      <NameDialog
        open={naming !== undefined}
        onOpenChange={(open) => !open && setNaming(undefined)}
        title="New view"
        submitLabel="Save view"
        onSubmit={create}
      />
    </>
  );
}

export function ViewSidebar({ views }: { views: Views }) {
  const { table, canSave, active, path, setNaming, rename, remove } = views;
  const [find, setFind] = useState('');
  const matches = (name: string) => name.toLowerCase().includes(find.trim().toLowerCase());

  const link = (id: string | undefined, name: string, type?: ViewType) => (
    <Link
      href={id ? `${path}?view=${id}` : path}
      aria-current={id === active?.id ? 'page' : undefined}
      className="flex min-w-0 grow items-center gap-2.5 self-stretch rounded-md px-2 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <ViewIcon type={type} />
      <span className="truncate">{name}</span>
    </Link>
  );
  const row = (current: boolean) =>
    cn('flex h-9 items-center rounded-md pr-1 hover:bg-accent', current && 'bg-accent font-medium');

  return (
    <aside className="flex w-60 shrink-0 flex-col gap-1 border-r bg-background p-2">
      {canSave && (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button variant="ghost" className="h-9 justify-start gap-2.5 px-2 font-normal" />
            }
          >
            <ListPlus />
            Create a view
          </DropdownMenuTrigger>
          <DropdownMenuContent className="w-auto min-w-44">
            {VIEW_TYPES.map((type) => (
              <DropdownMenuItem key={type} onClick={() => setNaming(type)}>
                <ViewIcon type={type} />
                {types[type].name}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      <label className="flex h-9 items-center gap-2.5 px-2 text-muted-foreground">
        <Search className="size-4 shrink-0" />
        <Input
          aria-label="Find a view"
          placeholder="Find a view"
          className="h-8 border-0 bg-transparent! p-0 focus-visible:ring-0"
          value={find}
          onChange={(event) => setFind(event.target.value)}
        />
      </label>
      <nav aria-label="Views" className="flex min-h-0 flex-col gap-0.5 overflow-y-auto">
        {matches('All records') && (
          <div className={row(!active)}>{link(undefined, 'All records')}</div>
        )}
        {table.views
          .filter(({ name }) => matches(name))
          .map((item) => (
            <div key={item.id} className={row(item.id === active?.id)}>
              {link(item.id, item.name, item.layout.type)}
              <ItemMenu
                kind="view"
                name={item.name}
                canChange={canSave}
                deleteWarning="The records stay."
                onRename={(name) => rename(item.id, name)}
                onDelete={() => remove(item)}
              />
            </div>
          ))}
      </nav>
    </aside>
  );
}
