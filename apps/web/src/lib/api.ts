import type {
  BaseDetail,
  BaseSummary,
  CellValue,
  CreateFieldInput,
  Field,
  RecordPage,
  TableDetail,
  TableRecord,
  TableSummary,
  UpdateFieldInput,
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
  getTable: (id: string) => request<TableDetail>('GET', at('tables', id)),
  createField: (tableId: string, field: CreateFieldInput) =>
    request<Field>('POST', `${at('tables', tableId)}/fields`, field),
  updateField: (id: string, changes: UpdateFieldInput) =>
    request<Field>('PATCH', at('fields', id), changes),
  listRecords: (tableId: string, cursor: string | null) =>
    request<RecordPage>(
      'GET',
      `${at('tables', tableId)}/records${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`,
    ),
  createRecord: async (tableId: string, values: Record<string, CellValue>) => {
    const body = { records: [{ values }] };
    return (await request<TableRecord[]>('POST', `${at('tables', tableId)}/records`, body))[0]!;
  },
  updateRecord: async (tableId: string, id: string, values: Record<string, CellValue>) => {
    const body = { records: [{ id, values }] };
    return (await request<TableRecord[]>('PATCH', `${at('tables', tableId)}/records`, body))[0]!;
  },
  deleteRecords: (tableId: string, ids: string[]) =>
    request<void>('POST', `${at('tables', tableId)}/records/delete`, { ids }),
  rename: (kind: 'workspaces' | 'bases' | 'tables', id: string, name: string) =>
    request<unknown>('PATCH', at(kind, id), { name }),
  remove: (kind: 'workspaces' | 'bases' | 'tables' | 'fields', id: string) =>
    request<void>('DELETE', at(kind, id)),
};
