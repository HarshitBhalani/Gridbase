'use client';

import { useMutation } from '@tanstack/react-query';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { authClient, explain, UNREACHABLE } from '@/lib/auth-client';
import { useSettings } from '@/lib/settings';
import { useHydrated } from '@/lib/use-hydrated';

/** Asks for a link to set a new password. */
export function ForgotPassword() {
  const way = useSettings()?.passwordReset;
  const isReady = useHydrated();
  const ask = useMutation({
    mutationFn: async (email: string) => {
      const { error } = await authClient.requestPasswordReset({ email }).catch(() => {
        throw new Error(UNREACHABLE);
      });
      if (error) throw new Error(explain(error, 'This email address does not look right.'));
    },
  });

  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        ask.mutate(String(new FormData(event.currentTarget).get('email')));
      }}
    >
      {way === null ? (
        <>
          <Title>Forgot your password?</Title>
          <p>This server cannot send emails yet. Ask the person who runs it for help.</p>
        </>
      ) : ask.isSuccess ? (
        <div role="status" className="flex flex-col gap-5">
          <Title>{way === 'terminal' ? 'Look in the terminal' : 'Look in your inbox'}</Title>
          <p className="wrap-anywhere">
            If there is an account for <strong className="font-medium">{ask.variables}</strong>,{' '}
            {way === 'terminal'
              ? 'the link is in the terminal where this server runs, because it does not send emails yet.'
              : 'a link is on its way.'}{' '}
            It works once, for one hour.
          </p>
          <p className="text-muted-foreground">
            {way === 'email' && 'Nothing there after a few minutes? Look in the spam folder too. '}
            <button
              type="button"
              className="font-medium text-foreground underline underline-offset-4"
              onClick={() => ask.reset()}
            >
              Use another address
            </button>
          </p>
        </div>
      ) : (
        <>
          <Title>Forgot your password?</Title>
          <p className="text-muted-foreground">
            Enter your email address to get a link that sets a new one.
          </p>
          <div className="flex flex-col gap-2">
            <Label htmlFor="email">Email</Label>
            <Input
              className="h-10"
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              required
            />
          </div>
          {ask.error && (
            <p role="alert" className="text-sm text-destructive">
              {ask.error.message}
            </p>
          )}
          <Button type="submit" size="lg" className="h-10" disabled={!isReady || ask.isPending}>
            Get a link
          </Button>
        </>
      )}
      <p className="text-sm text-muted-foreground">
        <Link href="/login" className="font-medium text-foreground underline underline-offset-4">
          Back to login
        </Link>
      </p>
    </form>
  );
}

function Title({ children }: { children: string }) {
  return <h1 className="mb-1 text-3xl font-semibold tracking-tight">{children}</h1>;
}
