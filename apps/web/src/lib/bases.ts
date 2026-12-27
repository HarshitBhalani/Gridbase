import type { BaseUseInput, HomeBase } from '@gridbase/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './api';

const queryKey = ['bases'];

/** All bases of the signed-in person, those opened last first. */
export function useBases() {
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey, queryFn: api.listBases });
  return {
    query,
    refresh: () => queryClient.invalidateQueries({ queryKey }),
    /** Shows at once, and goes back if it cannot be saved. */
    star: async (id: string, starred: boolean) => {
      const set = (value: boolean) =>
        queryClient.setQueryData<HomeBase[]>(queryKey, (bases) =>
          bases?.map((base) => (base.id === id ? { ...base, starred: value } : base)),
        );
      set(starred);
      await api.markBase(id, { starred } satisfies BaseUseInput).catch(() => set(!starred));
    },
  };
}

export const useWorkspaces = () =>
  useQuery({ queryKey: ['workspaces'], queryFn: api.listWorkspaces });

/** For people who have not chosen one. Their first one is made when it is needed. */
export async function firstWorkspace() {
  const [workspace] = await api.listWorkspaces();
  return workspace ?? api.createWorkspace('My workspace');
}

/** The page to open for a base: its first table, if it has one. */
export const baseLink = ({ id, tables }: Pick<HomeBase, 'id' | 'tables'>) =>
  tables[0] ? `/app/tables/${tables[0].id}` : `/app/bases/${id}`;
