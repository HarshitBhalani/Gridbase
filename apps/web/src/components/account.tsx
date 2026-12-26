'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { authClient, getSession, sessionKey } from '@/lib/auth-client';

export const useSession = () => useQuery({ queryKey: sessionKey, queryFn: getSession });

/** Sends visitors to the login page. The API checks every request on its own. */
export function SignedIn({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { data: session, error, refetch } = useSession();
  const signedOut = session === null;

  useEffect(() => {
    if (!signedOut) return;
    // An invitation goes on after the login. Other pages may belong to someone else by then.
    const invited = pathname.startsWith('/app/join/');
    router.replace(invited ? `/login?next=${encodeURIComponent(pathname)}` : '/login');
  }, [signedOut, pathname, router]);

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
  return session ? children : null;
}

export function AccountMenu({ side }: { side?: 'right' }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { data: session } = useSession();
  if (!session) return null;
  const { name, email } = session.user;

  async function logOut() {
    await authClient.signOut();
    queryClient.clear();
    router.replace('/login');
  }

  return (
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
      <DropdownMenuContent align="end" side={side} className="w-auto min-w-48">
        <div className="max-w-72 border-b px-2 pt-1 pb-2 text-sm">
          <p className="truncate font-medium">{name}</p>
          <p className="truncate text-muted-foreground">{email}</p>
        </div>
        <DropdownMenuItem className="mt-1" onClick={logOut}>
          Log out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
