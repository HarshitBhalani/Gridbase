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
  const notFound = query.error instanceof ApiError && query.error.status === 404;
  return (
    <div role="alert" className="flex flex-col items-start gap-3 p-6">
      <p>
        {notFound ? 'This page does not exist, or you do not have access.' : query.error?.message}
      </p>
      {notFound ? (
        <Link href="/app" className="underline underline-offset-4">
          Go to your workspaces
        </Link>
      ) : (
        <Button variant="outline" onClick={() => query.refetch()}>
          Try again
        </Button>
      )}
    </div>
  );
}
