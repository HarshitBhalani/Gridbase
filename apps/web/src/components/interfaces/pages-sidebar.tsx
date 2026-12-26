import type { InterfaceSummary, PageSummary, TableSummary } from '@gridbase/shared';
import { useQueryClient } from '@tanstack/react-query';
import { File, LayoutDashboard, Plus } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ItemMenu } from '@/components/item-menu';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';
import { editorPath, NewPageDialog } from './new-page-dialog';

interface PagesSidebarProps {
  baseId: string;
  tables: TableSummary[];
  interfaces: InterfaceSummary[];
  pageId: string;
}

/** All interfaces of a base with their pages. */
export function PagesSidebar({ baseId, tables, interfaces, pageId }: PagesSidebarProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  /** The interface that gets a new page, or "new" for a new interface. */
  const [adding, setAdding] = useState<string>();
  const [error, setError] = useState<string>();
  const open = interfaces.find(({ pages }) => pages.some(({ id }) => id === pageId));

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['interfaces', baseId] });
  /** Takes away what was deleted, before the next page is picked from what is left. */
  const drop = async (gone: string) => {
    const left = interfaces
      .filter(({ id }) => id !== gone)
      .map((item) => ({ ...item, pages: item.pages.filter(({ id }) => id !== gone) }));
    queryClient.setQueryData(['interfaces', baseId], left);
    if (!left.some(({ pages }) => pages.some(({ id }) => id === pageId))) {
      router.replace(`/app/bases/${baseId}/interfaces`);
    }
    await refresh();
  };
  const run = (action: Promise<unknown>) => {
    setError(undefined);
    action.catch((reason: Error) => setError(reason.message)).finally(() => void refresh());
  };

  function move(parent: InterfaceSummary, index: number, by: number) {
    const ids = parent.pages.map(({ id }) => id);
    const [moved] = ids.splice(index, 1);
    ids.splice(index + by, 0, moved!);
    run(api.reorderPages(parent.id, ids));
  }

  async function duplicate(parent: InterfaceSummary, page: PageSummary) {
    const { draft } = await api.getPage(page.id);
    const copy = await api.createPage(parent.id, { name: `${page.name} copy`, content: draft });
    await refresh();
    router.push(editorPath(baseId, copy.id));
  }

  return (
    <aside className="flex w-60 shrink-0 flex-col gap-3 overflow-y-auto border-r bg-background p-2">
      <DropdownMenu>
        <DropdownMenuTrigger
          render={<Button variant="ghost" className="h-9 justify-start gap-2.5 px-2 font-normal" />}
        >
          <Plus />
          Create new…
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-auto min-w-48">
          {open && (
            <DropdownMenuItem onClick={() => setAdding(open.id)}>
              <File />
              Page
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onClick={() => setAdding('new')}>
            <LayoutDashboard />
            Interface
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {error && (
        <p role="alert" className="px-2 text-sm text-destructive">
          {error}
        </p>
      )}
      <nav aria-label="Interfaces" className="flex flex-col gap-4">
        {interfaces.map((parent) => (
          <div key={parent.id} className="flex flex-col gap-0.5">
            <div className="flex h-8 items-center gap-1 pr-1 pl-2">
              <p className="min-w-0 flex-1 truncate text-sm font-medium">{parent.name}</p>
              <ItemMenu
                kind="interface"
                name={parent.name}
                deleteWarning="All pages in it are deleted too. The records stay."
                actions={[{ label: 'New page', onSelect: () => setAdding(parent.id) }]}
                onRename={(name) => api.rename('interfaces', parent.id, name).then(refresh)}
                onDelete={() => api.remove('interfaces', parent.id).then(() => drop(parent.id))}
              />
            </div>
            <ul className="ml-3.5 flex flex-col gap-0.5 border-l pl-1.5">
              {parent.pages.map((page, index) => {
                const current = page.id === pageId;
                return (
                  <li
                    key={page.id}
                    className={cn(
                      'flex h-8 items-center rounded-md pr-1 hover:bg-accent',
                      current && 'bg-accent font-medium',
                    )}
                  >
                    <Link
                      href={editorPath(baseId, page.id)}
                      aria-current={current ? 'page' : undefined}
                      className="flex min-w-0 flex-1 items-center self-stretch rounded-md px-2 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                    >
                      <span className="truncate">{page.name}</span>
                    </Link>
                    <ItemMenu
                      kind="page"
                      name={page.name}
                      deleteWarning="The records stay."
                      actions={[
                        { label: 'Duplicate', onSelect: () => run(duplicate(parent, page)) },
                        {
                          label: 'Move up',
                          disabled: index === 0,
                          onSelect: () => move(parent, index, -1),
                        },
                        {
                          label: 'Move down',
                          disabled: index === parent.pages.length - 1,
                          onSelect: () => move(parent, index, 1),
                        },
                      ]}
                      onRename={(name) => api.updatePage(page.id, { name }).then(refresh)}
                      onDelete={() => api.remove('pages', page.id).then(() => drop(page.id))}
                    />
                  </li>
                );
              })}
              {parent.pages.length === 0 && (
                <li className="px-2 py-1 text-sm text-muted-foreground">No pages yet</li>
              )}
            </ul>
          </div>
        ))}
      </nav>
      <NewPageDialog
        open={adding !== undefined}
        onOpenChange={(next) => !next && setAdding(undefined)}
        baseId={baseId}
        tables={tables}
        interfaceId={adding === 'new' ? undefined : adding}
      />
    </aside>
  );
}
