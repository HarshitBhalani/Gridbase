import { useQuery } from '@tanstack/react-query';
import { api } from './api';

/** The links that lead to the pages inside a workspace. */
export function useWorkspacePath() {
  const { data } = useQuery({ queryKey: ['workspaces'], queryFn: api.listWorkspaces });
  return (workspaceId: string) => [
    { href: '/app', name: 'Workspaces' },
    {
      href: `/app/workspaces/${workspaceId}`,
      name: data?.find(({ id }) => id === workspaceId)?.name ?? 'Workspace',
    },
  ];
}
