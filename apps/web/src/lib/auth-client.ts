import { createAuthClient } from 'better-auth/react';

// Uses /api/auth on the current origin.
export const authClient = createAuthClient();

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
