'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { QueryState } from '@/components/query-state';
import { api, ApiError } from '@/lib/api';
import { FormView } from './form-view';

/** A form for everyone who has its link. */
export function OpenFormPage({ token }: { token: string }) {
  const query = useQuery({
    queryKey: ['open-form', token],
    queryFn: () => api.openForm(token),
    // The form must not change while someone fills it in.
    staleTime: Infinity,
    retry: (count, error) => count < 3 && !(error instanceof ApiError && error.status !== 429),
  });
  const { error } = query;
  if (error instanceof ApiError && (error.status === 400 || error.status === 404)) {
    return (
      <FormFrame>
        <p role="alert">This form is closed. Ask for a new link.</p>
      </FormFrame>
    );
  }
  return (
    <FormFrame>
      <QueryState query={query}>
        {(form) => <FormView form={form} onSend={(answer) => api.answerForm(token, answer)} />}
      </QueryState>
    </FormFrame>
  );
}

function FormFrame({ children }: { children: ReactNode }) {
  return (
    <main className="flex min-h-dvh flex-col items-center gap-6 overflow-x-hidden bg-muted/60 px-3 py-6 sm:py-14">
      <div className="relative w-full max-w-xl rounded-2xl border bg-background p-6 shadow-sm sm:p-10">
        {children}
      </div>
      <p className="text-center text-sm text-muted-foreground">
        Never send passwords in a form. Made with{' '}
        <Link href="/" className="underline underline-offset-4">
          Gridbase
        </Link>
      </p>
    </main>
  );
}
