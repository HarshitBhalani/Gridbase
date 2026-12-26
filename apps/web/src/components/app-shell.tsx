'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { authClient, getSession, sessionKey } from '@/lib/auth-client';

/** Sends visitors to the login page. The API checks every request on its own. */
export function AppShell({ children }: { children: ReactNode }) {
  const router = useRouter();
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

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-12 items-center justify-between border-b px-4">
        <Link href="/app" className="font-semibold tracking-tight">
          Gridbase
        </Link>
        <div className="flex items-center gap-3 text-sm">
          <span className="hidden text-muted-foreground sm:inline">{session.user.email}</span>
          <Button variant="ghost" size="sm" onClick={logOut}>
            Log out
          </Button>
        </div>
      </header>
      {children}
    </div>
  );
}
