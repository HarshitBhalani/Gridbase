import { useQuery } from '@tanstack/react-query';
import { api } from './api';

/** What the server is set up for. Undefined until it is known. */
export function useSettings() {
  return useQuery({ queryKey: ['settings'], queryFn: api.getSettings, staleTime: Infinity }).data;
}
