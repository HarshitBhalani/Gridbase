'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { House } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { Logo } from '@/components/logo';
import { Tile } from '@/components/tile';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { api } from '@/lib/api';
import { authClient, getSession, sessionKey } from '@/lib/auth-client';
import { cn } from '@/lib/utils';

/** Sends visitors to the login page. The API checks every request on its own. */
export function AppShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const { data: session, error, refetch } = useQuery({ queryKey: sessionKey, queryFn: getSession });
  const signedOut = session === null;

  useEffect(() => {
    if (signedOut) router.replace('/login');
  }, [signedOut, router]);

  if (error && !session) {
    return (
      <main className="grid min-h-dvh place-items-center">
        <div role="alert" className="flex flex-col items-center gap-3">
          <p>Could not reach the server.</p>
          <Button variant="outline" onClick={() => refetch()}>
            Try again
          </Button>
        </div>
      </main>
    );
  }
  if (!session) return null;

  async function logOut() {
    await authClient.signOut();
    queryClient.clear();
    router.replace('/login');
  }

  const { name, email } = session.user;
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-12 shrink-0 items-center justify-between border-b px-4">
        <Link href="/app" className="flex items-center gap-2 font-semibold tracking-tight">
          <Logo />
          Gridbase
        </Link>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="secondary"
                size="icon"
                className="rounded-full text-xs font-semibold"
                aria-label="Your account"
              />
            }
          >
            {[...(name || email)][0]!.toUpperCase()}
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-auto min-w-48">
            <p className="max-w-72 truncate border-b px-2 pt-1 pb-2 text-sm text-muted-foreground">
              {email}
            </p>
            <DropdownMenuItem className="mt-1" onClick={logOut}>
              Log out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </header>
      {/* A table needs the whole width. */}
      {pathname.startsWith('/app/tables/') ? (
        children
      ) : (
        <div className="flex grow">
          <Sidebar pathname={pathname} />
          <div className="min-w-0 grow">{children}</div>
        </div>
      )}
    </div>
  );
}

function Sidebar({ pathname }: { pathname: string }) {
  const { data = [] } = useQuery({ queryKey: ['workspaces'], queryFn: api.listWorkspaces });
  const link = (href: string) => ({
    href,
    'aria-current': pathname === href ? ('page' as const) : undefined,
    className: cn(
      'flex h-9 items-center gap-2.5 rounded-lg px-2 text-sm hover:bg-accent',
      pathname === href && 'bg-accent font-medium',
    ),
  });
  return (
    <aside className="sticky top-0 hidden h-[calc(100dvh-3rem)] w-60 shrink-0 flex-col justify-between overflow-y-auto border-r p-3 md:flex">
      <nav aria-label="Workspaces">
        <Link {...link('/app')}>
          <House className="mx-1 size-4" />
          Home
        </Link>
        {data.length > 0 && (
          <p className="px-2 pt-5 pb-1.5 text-xs font-medium text-muted-foreground">Workspaces</p>
        )}
        {data.map(({ id, name }) => (
          <Link key={id} {...link(`/app/workspaces/${id}`)}>
            <Tile id={id} name={name} size="sm" />
            <span className="truncate">{name}</span>
          </Link>
        ))}
      </nav>
      <a
        href="/api/v1/docs"
        target="_blank"
        className="px-2 py-1.5 text-sm text-muted-foreground underline-offset-4 hover:underline"
      >
        API reference
      </a>
    </aside>
  );
}
