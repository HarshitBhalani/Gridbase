'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { buttonVariants } from '@/components/ui/button';
import { getSession, sessionKey } from '@/lib/auth-client';

/** People who are logged in go straight to their workspaces. */
export function AccountLinks() {
  const { data: session } = useQuery({ queryKey: sessionKey, queryFn: getSession });
  if (session) {
    return (
      <Link href="/app" className={buttonVariants({ size: 'lg' })}>
        Open workspaces
      </Link>
    );
  }
  return (
    <>
      <Link href="/login" className={buttonVariants({ size: 'lg', variant: 'ghost' })}>
        Log in
      </Link>
      <Link href="/signup" className={buttonVariants({ size: 'lg' })}>
        Sign up
      </Link>
    </>
  );
}
