'use client';

import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@gridbase/shared';
import { useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { authClient, explain, UNREACHABLE } from '@/lib/auth-client';
import { useSettings } from '@/lib/settings';
import { useHydrated } from '@/lib/use-hydrated';

interface AuthFormProps {
  mode: 'login' | 'signup';
  /** Where to go afterwards. */
  next?: string | string[];
}

export function AuthForm({ mode, next }: AuthFormProps) {
  // Only invitations, so nobody can make a link that leads somewhere else after the login.
  const invite = typeof next === 'string' && /^\/app\/join\/\w+$/.test(next) ? next : undefined;
  const isSignup = mode === 'signup';
  const router = useRouter();
  const queryClient = useQueryClient();
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);
  const isReady = useHydrated();
  const canReset = Boolean(useSettings()?.passwordReset);

  async function submit(form: FormData): Promise<string | undefined> {
    const email = String(form.get('email'));
    const password = String(form.get('password'));
    if (isSignup) {
      const signUp = await authClient.signUp.email({
        name: String(form.get('name')).trim(),
        email,
        password,
      });
      if (signUp.error) {
        return explain(signUp.error, signUp.error.message ?? 'Could not create the account.');
      }
    }
    const signIn = await authClient.signIn.email({ email, password });
    if (signIn.error) {
      // Sign-up never says that an email is taken, so this is where it shows.
      return explain(
        signIn.error,
        isSignup
          ? 'Could not create the account. If you already have one, log in instead.'
          : 'Wrong email or password.',
      );
    }
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    setError(undefined);
    const problem = await submit(form).catch(() => UNREACHABLE);
    if (problem) {
      setError(problem);
      setPending(false);
      return;
    }
    // Nothing from a previous account may stay on screen.
    queryClient.clear();
    router.replace(invite ?? '/app');
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-5">
      <h1 className="mb-3 text-3xl font-semibold tracking-tight">
        {isSignup ? 'Create your account' : 'Welcome to Gridbase'}
      </h1>
      {isSignup && (
        <div className="flex flex-col gap-2">
          <Label htmlFor="name">Name</Label>
          <Input
            className="h-10"
            id="name"
            name="name"
            autoComplete="name"
            required
            maxLength={100}
          />
        </div>
      )}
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
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <Label htmlFor="password">Password</Label>
          {!isSignup && canReset && (
            <Link
              href="/forgot-password"
              className="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
            >
              Forgot password?
            </Link>
          )}
        </div>
        <Input
          className="h-10"
          id="password"
          name="password"
          type="password"
          autoComplete={isSignup ? 'new-password' : 'current-password'}
          required
          minLength={isSignup ? PASSWORD_MIN_LENGTH : undefined}
          maxLength={PASSWORD_MAX_LENGTH}
          aria-describedby={isSignup ? 'password-hint' : undefined}
        />
        {isSignup && (
          <p id="password-hint" className="text-sm text-muted-foreground">
            At least {PASSWORD_MIN_LENGTH} characters.
          </p>
        )}
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Button type="submit" size="lg" className="h-10" disabled={!isReady || pending}>
        {isSignup ? 'Create account' : 'Log in'}
      </Button>
      <p className="text-sm text-muted-foreground">
        {isSignup ? 'Already have an account? ' : 'New to Gridbase? '}
        <Link
          href={{
            pathname: isSignup ? '/login' : '/signup',
            query: invite && { next: invite },
          }}
          className="font-medium text-foreground underline underline-offset-4"
        >
          {isSignup ? 'Log in' : 'Create an account'}
        </Link>
      </p>
    </form>
  );
}
