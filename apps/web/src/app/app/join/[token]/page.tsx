'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { use } from 'react';
import { Logo } from '@/components/logo';
import { Button, buttonVariants } from '@/components/ui/button';
import { api } from '@/lib/api';

/** Where the link of an invitation leads. */
export default function JoinPage({ params }: PageProps<'/app/join/[token]'>) {
  const { token } = use(params);
  const router = useRouter();
  const queryClient = useQueryClient();
  const invite = useQuery({
    queryKey: ['invite', token],
    queryFn: () => api.findInvite(token),
    retry: false,
  });
  const join = useMutation({
    mutationFn: () => api.join(token),
    onSuccess: async ({ workspaceId }) => {
      void queryClient.invalidateQueries({ queryKey: ['bases'] });
      await queryClient.invalidateQueries({ queryKey: ['workspaces'] });
      router.replace(`/app/workspaces/${workspaceId}`);
    },
  });
  const error = invite.error ?? join.error;
  return (
    <main className="grid min-h-dvh place-items-center bg-muted/60 p-6">
      <div className="flex w-full max-w-sm flex-col items-center gap-4 rounded-2xl border bg-background p-8 text-center shadow-sm">
        <Logo />
        {invite.data && (
          <>
            <h1 className="text-xl font-semibold tracking-tight wrap-anywhere">
              {invite.data.joined ? invite.data.workspace : `Join “${invite.data.workspace}”`}
            </h1>
            <p className="text-muted-foreground">
              {invite.data.joined
                ? 'You are already part of this workspace.'
                : 'You will be able to see and change everything in this workspace. Its members see your name and email address.'}
            </p>
            <Button
              size="lg"
              className="w-full"
              disabled={join.isPending}
              onClick={() => join.mutate()}
            >
              {invite.data.joined ? 'Open workspace' : 'Join workspace'}
            </Button>
          </>
        )}
        {error && (
          <>
            <p role="alert">{error.message}</p>
            <Link href="/app" className={buttonVariants({ variant: 'outline' })}>
              Go to your bases
            </Link>
          </>
        )}
      </div>
    </main>
  );
}
