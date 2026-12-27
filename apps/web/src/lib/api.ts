import {
  type AiSettings,
  type AnswerInput,
  type CommentInput,
  type RecordActivity,
  type RecordComment,
  type Attachment,
  type AutomationDetail,
  type AutomationRun,
  type CreateAutomationInput,
  type UpdateAutomationInput,
  type ServerSettings,
  type CreateFormInput,
  type FormDetail,
  type InviteInput,
  type InviteSummary,
  type OpenForm,
  type UpdateFormInput,
  type WorkspaceRole,
  type WorkspaceTeam,
  DEFAULT_RECORDS_PER_PAGE,
  MAX_RECORDS_PER_PAGE,
  type ApiActivity,
  type ApiKeySummary,
  type BaseDetail,
  type BasePlan,
  type BaseSummary,
  type BaseTrash,
  type BaseUseInput,
  type ConnectAiInput,
  type CreateApiKeyInput,
  type CreatedApiKey,
  type CreateFieldInput,
  type CreatePageInput,
  type CreateViewInput,
  type ElementData,
  type ElementDataInput,
  type Field,
  type FilledCells,
  type FillInput,
  type HomeBase,
  type InterfaceSummary,
  type InterfaceView,
  type PageDetail,
  type PageSummary,
  type QueryRecordsInput,
  type RecordPage,
  type RecordQuery,
  type SavedView,
  type TableRecord,
  type TableSummary,
  type TableWithViews,
  type TrashedBase,
  type TrashItemInput,
  type UpdateFieldInput,
  type UpdatePageInput,
  type UpdateViewInput,
  type WorkspaceSummary,
} from '@gridbase/shared';

export type RecordValues = TableRecord['values'];

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function request<T>(
  method: string,
  path: string,
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const isFile = body instanceof File;
  const response = await fetch(`/api/${path}`, {
    method,
    headers:
      body === undefined
        ? undefined
        : { 'Content-Type': isFile ? 'application/octet-stream' : 'application/json' },
    body: body === undefined ? undefined : isFile ? body : JSON.stringify(body),
    signal,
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
  listBases: () => request<HomeBase[]>('GET', 'bases'),
  markBase: (id: string, use: BaseUseInput) => request<void>('PUT', `${at('bases', id)}/use`, use),
  createBase: (workspaceId: string, name: string) =>
    request<BaseSummary>('POST', `${at('workspaces', workspaceId)}/bases`, { name }),
  getBase: (id: string) => request<BaseDetail>('GET', at('bases', id)),
  listInterfaces: (baseId: string) =>
    request<InterfaceSummary[]>('GET', `${at('bases', baseId)}/interfaces`),
  createInterface: (baseId: string, name: string) =>
    request<InterfaceSummary>('POST', `${at('bases', baseId)}/interfaces`, { name }),
  shareInterface: (id: string, shared: boolean) =>
    request<InterfaceSummary>('PUT', `${at('interfaces', id)}/share`, { shared }),
  createPage: (interfaceId: string, page: CreatePageInput) =>
    request<PageSummary>('POST', `${at('interfaces', interfaceId)}/pages`, page),
  reorderPages: (interfaceId: string, pageIds: string[]) =>
    request<void>('PUT', `${at('interfaces', interfaceId)}/page-order`, { pageIds }),
  getPage: (id: string) => request<PageDetail>('GET', at('pages', id)),
  updatePage: (id: string, changes: UpdatePageInput) =>
    request<PageDetail>('PATCH', at('pages', id), changes),
  publishPage: (id: string) => request<PageDetail>('PUT', `${at('pages', id)}/published`),
  unpublishPage: (id: string) => request<PageDetail>('DELETE', `${at('pages', id)}/published`),
  discardDraft: (id: string) => request<PageDetail>('DELETE', `${at('pages', id)}/draft`),
  readElement: (baseId: string, input: ElementDataInput) =>
    request<ElementData>('POST', `${at('bases', baseId)}/element-data`, input),
  /** `path` is that of an interface, or of a link to one. */
  viewInterface: (path: string, pageId: string | undefined) =>
    request<InterfaceView>('GET', pageId ? `${path}?page=${encodeURIComponent(pageId)}` : path),
  viewMore: (path: string, pageId: string, elementId: string, cursor: string) =>
    request<ElementData>(
      'GET',
      `${path}/${encodeURIComponent(pageId)}/${encodeURIComponent(elementId)}?cursor=${encodeURIComponent(cursor)}`,
    ),
  getSettings: () => request<ServerSettings>('GET', 'settings'),
  uploadFile: (tableId: string, file: File) =>
    request<Attachment>(
      'POST',
      `${at('tables', tableId)}/files?name=${encodeURIComponent(file.name)}`,
      file,
    ),
  listAutomations: (baseId: string) =>
    request<AutomationDetail[]>('GET', `${at('bases', baseId)}/automations`),
  createAutomation: (automation: CreateAutomationInput) =>
    request<AutomationDetail>('POST', 'automations', automation),
  updateAutomation: (id: string, changes: UpdateAutomationInput) =>
    request<AutomationDetail>('PATCH', at('automations', id), changes),
  listRuns: (id: string) => request<AutomationRun[]>('GET', `${at('automations', id)}/runs`),
  testAutomation: (id: string) => request<AutomationRun>('POST', `${at('automations', id)}/test`),
  repeatRun: (id: string, runId: string) =>
    request<AutomationRun>('POST', `${at('automations', id)}/${at('runs', runId)}/repeat`),
  listForms: (baseId: string) => request<FormDetail[]>('GET', `${at('bases', baseId)}/forms`),
  createForm: (form: CreateFormInput) => request<FormDetail>('POST', 'forms', form),
  updateForm: (id: string, changes: UpdateFormInput) =>
    request<FormDetail>('PATCH', at('forms', id), changes),
  shareForm: (id: string, shared: boolean) =>
    request<FormDetail>('PUT', `${at('forms', id)}/share`, { shared }),
  openForm: (token: string) => request<OpenForm>('GET', at('open-forms', token)),
  answerForm: (token: string, answer: AnswerInput) =>
    request<void>('POST', at('open-forms', token), answer),
  getTeam: (workspaceId: string) =>
    request<WorkspaceTeam>('GET', `${at('workspaces', workspaceId)}/team`),
  createInvite: (workspaceId: string, invite: InviteInput) =>
    request<WorkspaceTeam>('PUT', `${at('workspaces', workspaceId)}/invite`, invite),
  endInvite: (workspaceId: string) =>
    request<void>('DELETE', `${at('workspaces', workspaceId)}/invite`),
  setRole: (workspaceId: string, userId: string, role: WorkspaceRole) =>
    request<void>('PATCH', `${at('workspaces', workspaceId)}/${at('members', userId)}`, { role }),
  removeMember: (workspaceId: string, userId: string) =>
    request<void>('DELETE', `${at('workspaces', workspaceId)}/${at('members', userId)}`),
  findInvite: (token: string) => request<InviteSummary>('GET', at('invites', token)),
  join: (token: string) => request<{ workspaceId: string }>('POST', `${at('invites', token)}/join`),
  getAi: (workspaceId: string) => request<AiSettings>('GET', `${at('workspaces', workspaceId)}/ai`),
  connectAi: (workspaceId: string, input: ConnectAiInput) =>
    request<AiSettings>('PUT', `${at('workspaces', workspaceId)}/ai`, input),
  disconnectAi: (workspaceId: string) =>
    request<void>('DELETE', `${at('workspaces', workspaceId)}/ai`),
  /** Creates nothing. */
  planBase: (workspaceId: string, description: string, signal: AbortSignal) =>
    request<BasePlan>('POST', `${at('workspaces', workspaceId)}/ai/plan`, { description }, signal),
  /** Saves nothing. */
  fillCells: (tableId: string, input: FillInput, signal: AbortSignal) =>
    request<FilledCells>('POST', `${at('tables', tableId)}/fill`, input, signal),
  listApiKeys: (baseId: string) =>
    request<ApiKeySummary[]>('GET', `${at('bases', baseId)}/api-keys`),
  createApiKey: (baseId: string, key: CreateApiKeyInput) =>
    request<CreatedApiKey>('POST', `${at('bases', baseId)}/api-keys`, key),
  revokeApiKey: (id: string) => request<void>('DELETE', at('api-keys', id)),
  getApiActivity: (baseId: string) =>
    request<ApiActivity>('GET', `${at('bases', baseId)}/api-activity`),
  createTable: (baseId: string, name: string) =>
    request<TableSummary>('POST', `${at('bases', baseId)}/tables`, { name }),
  getTable: (id: string) => request<TableWithViews>('GET', at('tables', id)),
  createField: (tableId: string, field: CreateFieldInput) =>
    request<Field>('POST', `${at('tables', tableId)}/fields`, field),
  updateField: (id: string, changes: UpdateFieldInput) =>
    request<Field>('PATCH', at('fields', id), changes),
  createView: (tableId: string, view: CreateViewInput) =>
    request<SavedView>('POST', `${at('tables', tableId)}/views`, view),
  updateView: (id: string, changes: UpdateViewInput) =>
    request<SavedView>('PATCH', at('views', id), changes),
  /** The first page is small, to show something quickly. */
  queryRecords: (tableId: string, view: RecordQuery, cursor: string | null) =>
    request<RecordPage>('POST', `${at('tables', tableId)}/records/query`, {
      ...view,
      cursor: cursor ?? undefined,
      limit: cursor ? MAX_RECORDS_PER_PAGE : DEFAULT_RECORDS_PER_PAGE,
    } satisfies QueryRecordsInput),
  reorderFields: (tableId: string, fieldIds: string[]) =>
    request<void>('PUT', `${at('tables', tableId)}/field-order`, { fieldIds }),
  createRecords: (tableId: string, records: { values: RecordValues }[]) =>
    request<TableRecord[]>('POST', `${at('tables', tableId)}/records`, { records }),
  updateRecords: (tableId: string, records: { id: string; values: RecordValues }[]) =>
    request<TableRecord[]>('PATCH', `${at('tables', tableId)}/records`, { records }),
  deleteRecords: (tableId: string, ids: string[]) =>
    request<void>('POST', `${at('tables', tableId)}/records/delete`, { ids }),
  restoreRecords: (tableId: string, ids: string[]) =>
    request<void>('POST', `${at('tables', tableId)}/records/restore`, { ids }),
  listTrashedBases: () => request<TrashedBase[]>('GET', 'trash'),
  getTrash: (baseId: string) => request<BaseTrash>('GET', `${at('bases', baseId)}/trash`),
  restore: (item: TrashItemInput) => request<void>('POST', 'trash/restore', item),
  /** For good. It must be in the trash already. */
  removeForGood: (item: TrashItemInput) => request<void>('POST', 'trash/delete', item),
  getActivity: (tableId: string, recordId: string) =>
    request<RecordActivity>('GET', `${at('tables', tableId)}/${at('records', recordId)}/activity`),
  addComment: (tableId: string, recordId: string, comment: CommentInput) =>
    request<RecordComment>(
      'POST',
      `${at('tables', tableId)}/${at('records', recordId)}/comments`,
      comment,
    ),
  updateComment: (id: string, comment: CommentInput) =>
    request<RecordComment>('PATCH', at('comments', id), comment),
  rename: (
    kind: 'workspaces' | 'bases' | 'tables' | 'interfaces' | 'forms',
    id: string,
    name: string,
  ) => request<unknown>('PATCH', at(kind, id), { name }),
  remove: (
    kind:
      | 'workspaces'
      | 'bases'
      | 'tables'
      | 'fields'
      | 'views'
      | 'interfaces'
      | 'pages'
      | 'forms'
      | 'automations'
      | 'comments',
    id: string,
  ) => request<void>('DELETE', at(kind, id)),
};
