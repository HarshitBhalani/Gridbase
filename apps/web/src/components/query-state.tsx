import type { UseQueryResult } from '@tanstack/react-query';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { ApiError } from '@/lib/api';

/** Shows loading and error states, then the content. */
export function QueryState<T>({
  query,
  children,
}: {
  query: UseQueryResult<T>;
  children: (data: T) => ReactNode;
}) {
  if (query.data !== undefined) return children(query.data);
  if (query.isPending) {
    return (
      <p role="status" className="p-6 text-muted-foreground">
        Loading…
      </p>
    );
  }
  if (query.error instanceof ApiError && query.error.status === 404) return <NotFound />;
  return (
    <div role="alert" className="flex flex-col items-start gap-3 p-6">
      <p>{query.error?.message}</p>
      <Button variant="outline" onClick={() => query.refetch()}>
        Try again
      </Button>
    </div>
  );
}

export function NotFound() {
  return (
    <div role="alert" className="flex flex-col items-start gap-3 p-6">
      <p>This page does not exist, or you do not have access.</p>
      <Link href="/app" className="underline underline-offset-4">
        Go to your bases
      </Link>
    </div>
  );
}
