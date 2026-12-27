'use client';

import { useQueryClient } from '@tanstack/react-query';
import { BookOpen, House, Menu, Plus, Search, Star, Trash2, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { useParams, usePathname, useRouter } from 'next/navigation';
import type { ReactNode } from 'react';
import { AccountMenu } from '@/components/account';
import { CreateButton } from '@/components/create-button';
import { Logo } from '@/components/logo';
import { Tile } from '@/components/tile';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { useWorkspaces } from '@/lib/bases';
import { useSidebar } from '@/lib/use-sidebar';
import { cn } from '@/lib/utils';
import { useNewBase } from './new-base';
import { useSearch } from './search-dialog';

export function HomeShell({ children }: { children: ReactNode }) {
  const sidebar = useSidebar();
  const openSearch = useSearch();
  return (
    <div className="flex h-dvh flex-col">
      <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b px-3">
        <div className="flex items-center gap-2 sm:flex-1">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Show or hide the menu"
            onClick={sidebar.toggle}
          >
            <Menu />
          </Button>
          <Link href="/app" className="flex items-center gap-2.5 font-semibold tracking-tight">
            <Logo />
            <span className="hidden sm:inline">Gridbase</span>
          </Link>
        </div>
        <button
          type="button"
          onClick={openSearch}
          className="flex h-9 min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-full border bg-background px-3.5 text-sm text-muted-foreground shadow-xs outline-none hover:shadow-sm focus-visible:ring-3 focus-visible:ring-ring/50 sm:max-w-sm"
        >
          <Search className="size-4 shrink-0" />
          <span className="flex-1 truncate text-left">Search</span>
          <kbd className="hidden font-sans text-xs sm:inline">Ctrl K</kbd>
        </button>
        <div className="flex justify-end sm:flex-1">
          <AccountMenu />
        </div>
      </header>
      <div className="relative flex min-h-0 flex-1">
        <div {...sidebar.props}>
          <Sidebar />
        </div>
        <main className="min-w-0 flex-1 overflow-y-auto bg-muted/50">
          <div className="mx-auto flex max-w-7xl flex-col gap-8 px-5 py-8 sm:px-10">{children}</div>
        </main>
      </div>
    </div>
  );
}

function Sidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const { workspaceId } = useParams<{ workspaceId?: string }>();
  const queryClient = useQueryClient();
  const openNewBase = useNewBase();
  const { data: workspaces = [] } = useWorkspaces();
  const item = 'flex h-9 items-center gap-3 rounded-lg px-2.5 text-sm hover:bg-accent';
  const link = (href: string) => ({
    href,
    'aria-current': pathname === href ? ('page' as const) : undefined,
    className: cn(item, pathname === href && 'bg-accent font-medium'),
  });
  const page = (href: string, name: string, Icon: LucideIcon) => (
    <Link {...link(href)}>
      <Icon className="size-4 shrink-0" />
      {name}
    </Link>
  );

  async function createWorkspace(name: string) {
    const { id } = await api.createWorkspace(name);
    await queryClient.invalidateQueries({ queryKey: ['workspaces'] });
    router.push(`/app/workspaces/${id}`);
  }

  return (
    <aside className="flex w-64 shrink-0 flex-col gap-4 overflow-y-auto border-r bg-background p-3">
      <nav aria-label="Pages" className="flex flex-col gap-0.5">
        {page('/app', 'Home', House)}
        {page('/app/starred', 'Starred', Star)}
        {page('/app/trash', 'Trash', Trash2)}
      </nav>
      <nav aria-label="Workspaces" className="flex flex-col gap-0.5">
        <div className="flex h-8 items-center justify-between pr-1 pl-2.5">
          <p className="text-sm font-medium">Workspaces</p>
          <CreateButton kind="workspace" compact onCreate={createWorkspace} />
        </div>
        {workspaces.map(({ id, name }) => (
          <Link key={id} {...link(`/app/workspaces/${id}`)}>
            <Tile id={id} name={name} size="sm" />
            <span className="truncate">{name}</span>
          </Link>
        ))}
      </nav>
      <div className="mt-auto flex flex-col gap-0.5 border-t pt-3">
        <a href="/api/v1/docs" target="_blank" className={item}>
          <BookOpen className="size-4" />
          API reference
        </a>
        <Button size="lg" className="mt-2" onClick={() => openNewBase({ workspaceId })}>
          <Plus />
          Create
        </Button>
      </div>
    </aside>
  );
}
