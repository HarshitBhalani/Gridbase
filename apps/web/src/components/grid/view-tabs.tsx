import type { SavedView, TableWithViews } from '@gridbase/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ItemMenu } from '@/components/item-menu';
import { NameDialog } from '@/components/name-dialog';
import { Button, buttonVariants } from '@/components/ui/button';
import { api } from '@/lib/api';
import { toDraft, toView, type ViewDraft } from './view';

interface ViewTabsProps {
  table: TableWithViews;
  /** Undefined while all records are shown. */
  active: SavedView | undefined;
  draft: ViewDraft;
  onReset: (draft: ViewDraft) => void;
}

/** The saved views of a table. The address names the open one, so it survives a reload. */
export function ViewTabs({ table, active, draft, onReset }: ViewTabsProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [naming, setNaming] = useState(false);
  const path = `/app/tables/${table.id}`;
  const view = toView(draft, table.fields);
  const saved = toDraft(active?.view);
  const changed = JSON.stringify(view) !== JSON.stringify(toView(saved, table.fields));

  function setViews(change: (views: SavedView[]) => SavedView[]) {
    queryClient.setQueryData<TableWithViews>(
      ['table', table.id],
      (data) => data && { ...data, views: change(data.views) },
    );
  }
  const replace = (updated: SavedView) =>
    setViews((views) => views.map((other) => (other.id === updated.id ? updated : other)));

  const save = useMutation({
    mutationFn: async (id: string) => replace(await api.updateView(id, { view })),
  });

  async function create(name: string) {
    const created = await api.createView(table.id, { name, view });
    setViews((views) => [...views, created]);
    router.push(`${path}?view=${created.id}`);
  }

  async function remove({ id }: SavedView) {
    await api.remove('views', id);
    router.replace(path);
    setViews((views) => views.filter((other) => other.id !== id));
  }

  const tab = (id: string | undefined, name: string) => (
    <Link
      href={id ? `${path}?view=${id}` : path}
      aria-current={id === active?.id ? 'page' : undefined}
      className={buttonVariants({ variant: id === active?.id ? 'secondary' : 'ghost', size: 'sm' })}
    >
      <span className="max-w-48 truncate">{name}</span>
    </Link>
  );

  return (
    <div className="flex flex-wrap items-center gap-2 border-b px-4 py-2">
      <nav aria-label="Views" className="flex flex-wrap items-center gap-1">
        {tab(undefined, 'All records')}
        {table.views.map((item) => (
          <div key={item.id} className="flex items-center">
            {tab(item.id, item.name)}
            {item.id === active?.id && (
              <ItemMenu
                kind="view"
                name={item.name}
                deleteWarning="The records stay."
                onRename={async (name) => replace(await api.updateView(item.id, { name }))}
                onDelete={() => remove(item)}
              />
            )}
          </div>
        ))}
      </nav>
      {changed && (
        <div className="flex items-center gap-1">
          {active && (
            <Button
              variant="outline"
              size="sm"
              disabled={save.isPending}
              onClick={() => save.mutate(active.id)}
            >
              Save changes
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={() => setNaming(true)}>
            Save as new view
          </Button>
          <Button variant="ghost" size="sm" onClick={() => onReset(saved)}>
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
        open={naming}
        onOpenChange={setNaming}
        title="New view"
        submitLabel="Save view"
        onSubmit={create}
      />
    </div>
  );
}
