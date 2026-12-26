import type {
  BaseDetail,
  BaseSummary,
  TableSummary,
  WorkspaceDetail,
  WorkspaceSummary,
} from '@gridbase/shared';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await fetch(`/api/${path}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) {
    const error: { message?: string | string[] } | null = await response.json().catch(() => null);
    const message = [error?.message].flat().filter(Boolean).join(', ');
    throw new ApiError(response.status, message || 'Something went wrong. Try again.');
  }
  return (response.status === 204 ? undefined : await response.json()) as T;
}

const at = (kind: string, id: string) => `${kind}/${encodeURIComponent(id)}`;

export const api = {
  listWorkspaces: () => request<WorkspaceSummary[]>('GET', 'workspaces'),
  createWorkspace: (name: string) => request<WorkspaceSummary>('POST', 'workspaces', { name }),
  getWorkspace: (id: string) => request<WorkspaceDetail>('GET', at('workspaces', id)),
  createBase: (workspaceId: string, name: string) =>
    request<BaseSummary>('POST', `${at('workspaces', workspaceId)}/bases`, { name }),
  getBase: (id: string) => request<BaseDetail>('GET', at('bases', id)),
  createTable: (baseId: string, name: string) =>
    request<TableSummary>('POST', `${at('bases', baseId)}/tables`, { name }),
  rename: (kind: 'workspaces' | 'bases' | 'tables', id: string, name: string) =>
    request<unknown>('PATCH', at(kind, id), { name }),
  remove: (kind: 'workspaces' | 'bases' | 'tables', id: string) =>
    request<void>('DELETE', at(kind, id)),
};
