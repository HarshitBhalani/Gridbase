'use client';

import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@gridbase/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { Button, buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { authClient, explain, UNREACHABLE } from '@/lib/auth-client';

/** Where the link of a forgotten password leads. */
export function ResetPassword({ token }: { token: string }) {
  const queryClient = useQueryClient();
  const [password, setPassword] = useState('');
  const save = useMutation({
    /** Resolves with whether the link still worked. */
    mutationFn: async () => {
      const { error } = await authClient
        .resetPassword({ token, newPassword: password })
        .catch(() => {
          throw new Error(UNREACHABLE);
        });
      if (error?.code === 'INVALID_TOKEN') return false;
      if (error) throw new Error(explain(error, error.message ?? 'Could not save the password.'));
      // The login of this browser has ended too.
      queryClient.removeQueries();
      return true;
    },
  });

  if (save.data) {
    return (
      <div role="status" className="flex flex-col items-start gap-5">
        <h1 className="text-3xl font-semibold tracking-tight">Your new password is saved</h1>
        <p>You were logged out everywhere. Log in with the new password.</p>
        <Link href="/login" className={buttonVariants({ size: 'lg', className: 'h-10 w-full' })}>
          Log in
        </Link>
      </div>
    );
  }
  if (!token || save.data === false) {
    return (
      <div role="alert" className="flex flex-col items-start gap-5">
        <h1 className="text-3xl font-semibold tracking-tight">This link does not work anymore</h1>
        <p>It works once, for one hour.</p>
        <Link
          href="/forgot-password"
          className={buttonVariants({ size: 'lg', className: 'h-10 w-full' })}
        >
          Get a new link
        </Link>
      </div>
    );
  }
  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate();
      }}
    >
      <h1 className="mb-1 text-3xl font-semibold tracking-tight">Set a new password</h1>
      <div className="flex flex-col gap-2">
        <Label htmlFor="password">New password</Label>
        <Input
          className="h-10"
          id="password"
          type="password"
          autoComplete="new-password"
          required
          minLength={PASSWORD_MIN_LENGTH}
          maxLength={PASSWORD_MAX_LENGTH}
          aria-describedby="password-hint"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
        <p id="password-hint" className="text-sm text-muted-foreground">
          At least {PASSWORD_MIN_LENGTH} characters.
        </p>
      </div>
      {save.error && (
        <p role="alert" className="text-sm text-destructive">
          {save.error.message}
        </p>
      )}
      <Button type="submit" size="lg" className="h-10" disabled={save.isPending}>
        Save password
      </Button>
    </form>
  );
}
