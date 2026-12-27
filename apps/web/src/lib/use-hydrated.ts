import { useSyncExternalStore } from 'react';

const never = () => () => {};

/**
 * Whether the page reacts already. Before that, the browser would send a form by itself,
 * with all that was typed (passwords too) in the address.
 */
export const useHydrated = () =>
  useSyncExternalStore(
    never,
    () => true,
    () => false,
  );
