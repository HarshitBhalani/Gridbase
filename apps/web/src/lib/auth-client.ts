import { createAuthClient } from 'better-auth/react';

// Uses /api/auth on the current origin.
export const authClient = createAuthClient();

type AuthError = { status: number; code?: string; message?: string };

/** Explains what did not work. `fallback` is for when the server understood, but refused. */
export function explain(error: AuthError, fallback: string): string {
  if (error.status === 429) return 'Too many attempts. Wait a minute and try again.';
  if (error.code === 'EMAIL_PASSWORD_SIGN_UP_DISABLED') {
    return 'New accounts are closed on this server.';
  }
  if (error.status >= 500) return 'The server is not responding. Try again.';
  return fallback;
}

export const UNREACHABLE = 'Could not reach the server. Try again.';

/**
 * The session is read through TanStack Query, not `authClient.useSession()`: that hook still
 * reports "signed out" for a moment after login, which sent people back to the login page.
 */
export const sessionKey = ['session'];

export async function getSession() {
  const { data, error } = await authClient.getSession();
  if (error) throw new Error(error.message ?? 'Could not load the session.');
  return data;
}
