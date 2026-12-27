import { z } from 'zod';

export * from './cell-text.js';
export * from './csv.js';
export * from './delimited.js';

export const NAME_MAX_LENGTH = 100;
export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 128;

const name = z
  .string()
  .trim()
  .min(1, 'Enter a name')
  .max(NAME_MAX_LENGTH)
  .regex(/^\P{Cc}*$/u, 'Remove line breaks and control characters');

/** Body for creating or renaming a workspace, base or table. */
export const nameInput = z.strictObject({ name });
export type NameInput = z.infer<typeof nameInput>;

export const idParam = z.string().regex(/^[a-z]+_[0-9a-z]{16}$/, 'Invalid ID');

export type WorkspaceRole = 'OWNER' | 'MEMBER';

export interface TableSummary {
  id: string;
  name: string;
}

export interface BaseSummary {
  id: string;
  name: string;
}

export interface BaseDetail extends BaseSummary {
  workspaceId: string;
  tables: TableSummary[];
}

/** A base on the home page of a user. */
export interface HomeBase extends BaseDetail {
  /** When this user last opened it. */
  openedAt: string | null;
  starred: boolean;
}

/** What a user did with a base. Only they see it. */
export const baseUseInput = z
  .strictObject({ opened: z.literal(true).optional(), starred: z.boolean().optional() })
  .refine((use) => Object.values(use).some((value) => value !== undefined), 'Nothing to change');
export type BaseUseInput = z.infer<typeof baseUseInput>;

export interface WorkspaceSummary {
  id: string;
  name: string;
  role: WorkspaceRole;
}

export interface WorkspaceDetail extends WorkspaceSummary {
  bases: BaseSummary[];
}

export const FIELD_TYPES = ['TEXT', 'NUMBER', 'DATE', 'CHECKBOX', 'SELECT', 'FILES'] as const;
export type FieldType = (typeof FIELD_TYPES)[number];
/** Files have no order and no groups. */
export const canSort = (type: FieldType) => type !== 'FILES';

export const MAX_FIELDS = 200;
export const MAX_CHOICES = 200;
export const MAX_TEXT_LENGTH = 100_000;
export const MAX_RECORDS_PER_WRITE = 500;
export const MAX_RECORDS_PER_PAGE = 500;
export const DEFAULT_RECORDS_PER_PAGE = 100;
export const MAX_SEARCH_LENGTH = 200;
export const MAX_CONDITIONS = 20;
export const MAX_SORTS = 5;
/** For requests that only name records, such as deleting. */
export const MAX_IDS_PER_REQUEST = 500;
export const DEFAULT_FIELD_WIDTH = 200;
export const MIN_FIELD_WIDTH = 60;
export const MAX_FIELD_WIDTH = 1000;

/** One option of a SELECT field. Records store its ID, so it can be renamed freely. */
export interface Choice {
  id: string;
  name: string;
}

export interface Field {
  id: string;
  name: string;
  type: FieldType;
  /** Column width in pixels. */
  width: number;
  /** Empty unless the type is SELECT. */
  choices: Choice[];
}

export interface TableDetail extends TableSummary {
  baseId: string;
  fields: Field[];
}

/** A search, filter and sort order that was saved under a name. */
export interface SavedView {
  id: string;
  name: string;
  /** Both can refer to fields and choices that were deleted since. */
  view: RecordView;
  layout: ViewLayout;
}

export interface TableWithViews extends TableDetail {
  views: SavedView[];
}

const uniqueNames = (choices: { name: string }[]) =>
  new Set(choices.map((choice) => choice.name.toLowerCase())).size === choices.length;
const UNIQUE_CHOICES = 'Choices need different names';

export const createFieldInput = z
  .strictObject({
    name,
    type: z.enum(FIELD_TYPES),
    choices: z
      .array(z.strictObject({ name }))
      .max(MAX_CHOICES)
      .refine(uniqueNames, UNIQUE_CHOICES)
      .default([]),
  })
  .refine((field) => field.type === 'SELECT' || field.choices.length === 0, {
    path: ['choices'],
    message: 'Only a SELECT field has choices',
  });
export type CreateFieldInput = z.input<typeof createFieldInput>;

/** `choices` replaces the whole list: keep a choice by sending its ID, add one by leaving it out. */
export const updateFieldInput = z
  .strictObject({
    name: name.optional(),
    width: z.number().int().min(MIN_FIELD_WIDTH).max(MAX_FIELD_WIDTH).optional(),
    choices: z
      .array(z.strictObject({ id: idParam.optional(), name }))
      .max(MAX_CHOICES)
      .refine(uniqueNames, UNIQUE_CHOICES)
      .optional(),
  })
  .refine(
    (field) => Object.values(field).some((value) => value !== undefined),
    'Nothing to change',
  );
export type UpdateFieldInput = z.infer<typeof updateFieldInput>;

/** All field IDs of a table in their new order. */
export const fieldOrderInput = z.strictObject({ fieldIds: z.array(idParam).max(MAX_FIELDS) });
export type FieldOrderInput = z.infer<typeof fieldOrderInput>;

/**
 * TEXT: string, NUMBER: number, DATE: "2026-12-31", CHECKBOX: boolean, SELECT: choice ID,
 * FILES: a list that is never empty. Empty cells are null.
 */
export type CellValue = string | number | boolean | null | Attachment[];

/** A file in a cell. Only the ID counts when a cell is changed. */
export interface Attachment {
  id: string;
  name: string;
  /** Known for images and PDFs, "application/octet-stream" for everything else. */
  type: string;
  /** In bytes. */
  size: number;
  /** For people without a login. Works for a few hours. */
  url?: string;
}

export const MAX_FILES_PER_CELL = 20;
/** The types that browsers can show and that cannot contain a program. */
export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif'];

export const uploadQuery = z.strictObject({
  /** The name of the file. */
  name: z
    .string()
    .trim()
    .min(1, 'The file needs a name')
    .max(200, 'The name of the file is too long')
    .regex(/^\P{Cc}*$/u, 'The name of the file has characters that do not work')
    // Slashes belong to folders, and the others can make "exe.png" out of "gnp.exe".
    .transform((name) => name.replace(/[/\\\u202A-\u202E\u2066-\u2069]/g, '_')),
});
export type UploadQuery = z.infer<typeof uploadQuery>;

/** What this server can do, for everyone who opens it. */
export interface ServerSettings {
  /** Null when there is no place to keep files. */
  maxFileBytes: number | null;
  /** Where someone finds the link to set a new password. Null when the server cannot send one. */
  passwordReset: 'email' | 'terminal' | null;
}

export interface TableRecord {
  id: string;
  createdAt: string;
  updatedAt: string;
  /** Cell values by field ID. */
  values: Record<string, CellValue>;
}

export interface RecordPage {
  records: TableRecord[];
  /** Pass as `cursor` to get the next page. Null on the last page. */
  nextCursor: string | null;
  /** How many records match in all. Only counted for the first page, null on the others. */
  total: number | null;
}

/** What each field type can be compared with. Text ignores upper and lower case. */
export const FILTER_OPERATORS = {
  TEXT: ['contains', 'notContains', 'is', 'isNot', 'isEmpty', 'isNotEmpty'],
  NUMBER: ['is', 'isNot', 'gt', 'gte', 'lt', 'lte', 'isEmpty', 'isNotEmpty'],
  DATE: ['is', 'isNot', 'gt', 'gte', 'lt', 'lte', 'isEmpty', 'isNotEmpty'],
  CHECKBOX: ['is'],
  SELECT: ['is', 'isNot', 'isEmpty', 'isNotEmpty'],
  FILES: ['isNotEmpty', 'isEmpty'],
} as const satisfies Record<FieldType, readonly string[]>;
export type FilterOperator = (typeof FILTER_OPERATORS)[FieldType][number];

/** False for operators that only look at whether a cell is empty. */
export const needsValue = (operator: FilterOperator) =>
  operator !== 'isEmpty' && operator !== 'isNotEmpty';

// Each value is checked against its field on the server.
const values = z.record(z.string(), z.unknown());

export const listRecordsQuery = z.strictObject({
  limit: z.coerce.number().int().min(1).max(MAX_RECORDS_PER_PAGE).default(DEFAULT_RECORDS_PER_PAGE),
  cursor: z
    .string()
    .max(10_000)
    .regex(/^[\w-]+$/, 'Invalid cursor')
    .optional(),
});
export type ListRecordsQuery = z.infer<typeof listRecordsQuery>;

/** Search, filter and sort. Whether they fit the fields of the table is checked on the server. */
export const recordViewInput = z.strictObject({
  /** Finds records with this text in any field except checkboxes. */
  search: z
    .string()
    .trim()
    .max(MAX_SEARCH_LENGTH)
    .regex(/^\P{Cc}*$/u, 'Remove line breaks and control characters')
    .optional(),
  filter: z
    .strictObject({
      match: z.enum(['all', 'any']).default('all'),
      conditions: z
        .array(
          z.strictObject({
            fieldId: idParam,
            operator: z.enum(Object.values(FILTER_OPERATORS).flat()),
            value: z.union([z.string().max(1000), z.number(), z.boolean()]).optional(),
          }),
        )
        .max(MAX_CONDITIONS),
    })
    .optional(),
  /** The first entry matters most. Empty cells always come last. */
  sort: z
    .array(z.strictObject({ fieldId: idParam, direction: z.enum(['asc', 'desc']).default('asc') }))
    .max(MAX_SORTS)
    .refine(
      (sort) => new Set(sort.map(({ fieldId }) => fieldId)).size === sort.length,
      'Sort by each field once',
    )
    .optional(),
});
export type RecordView = z.infer<typeof recordViewInput>;
export type FilterCondition = NonNullable<RecordView['filter']>['conditions'][number];

export const ROW_HEIGHTS = ['short', 'medium', 'tall'] as const;
export type RowHeight = (typeof ROW_HEIGHTS)[number];

export const VIEW_TYPES = ['grid', 'kanban', 'calendar'] as const;
export type ViewType = (typeof VIEW_TYPES)[number];

/** How a view looks. It does not change which records are found. */
export const viewLayoutInput = z.strictObject({
  /** A grid, unless there is another type. */
  type: z.enum(VIEW_TYPES).optional(),
  hidden: z.array(idParam).max(MAX_FIELDS).optional(),
  rowHeight: z.enum(ROW_HEIGHTS).optional(),
  /** Records with the same value in this field are shown together. */
  groupBy: idParam.optional(),
  /** Records get the colour of their choice in this SELECT field. */
  colorBy: idParam.optional(),
  /** Each choice of this SELECT field is a column of a kanban view. */
  stackBy: idParam.optional(),
  /** The DATE field that places records in a calendar view. */
  dateBy: idParam.optional(),
});
export type ViewLayout = z.infer<typeof viewLayoutInput>;

export const MAX_VIEWS = 100;
export const createViewInput = z.strictObject({
  name,
  view: recordViewInput,
  layout: viewLayoutInput.optional(),
});
export type CreateViewInput = z.infer<typeof createViewInput>;
export const updateViewInput = createViewInput
  .partial()
  .refine(
    (input) => Object.values(input).some((value) => value !== undefined),
    'Nothing to change',
  );
export type UpdateViewInput = z.infer<typeof updateViewInput>;

export const queryRecordsInput = listRecordsQuery.extend(recordViewInput.shape).extend({
  /** Only records with a date in this range, whatever the filter says. For calendars. */
  within: z.strictObject({ fieldId: idParam, from: z.iso.date(), to: z.iso.date() }).optional(),
});
/** Which records to find, and in which order. */
export type RecordQuery = Omit<z.infer<typeof queryRecordsInput>, 'limit' | 'cursor'>;
export type QueryRecordsInput = z.infer<typeof queryRecordsInput>;

const createRecordsUpTo = (max: number) =>
  z.strictObject({
    records: z.array(z.strictObject({ values })).min(1).max(max),
  });
const updateRecordsUpTo = (max: number) =>
  z.strictObject({
    records: z
      .array(z.strictObject({ id: idParam, values }))
      .min(1)
      .max(max)
      .refine(
        (records) => new Set(records.map((record) => record.id)).size === records.length,
        'Each record can appear once',
      ),
  });

export const createRecordsInput = createRecordsUpTo(MAX_RECORDS_PER_WRITE);
export type CreateRecordsInput = z.infer<typeof createRecordsInput>;
export const updateRecordsInput = updateRecordsUpTo(MAX_RECORDS_PER_WRITE);
export type UpdateRecordsInput = z.infer<typeof updateRecordsInput>;

/** For deleting records and for bringing them back. */
export const recordIdsInput = z.strictObject({
  ids: z.array(idParam).min(1).max(MAX_IDS_PER_REQUEST),
});
export type RecordIdsInput = z.infer<typeof recordIdsInput>;

/** Limits of the public API, which are lower than those of the web app. */
export const API_RECORDS_PER_PAGE = 100;
export const API_RECORDS_PER_WRITE = 50;
export const apiCreateRecordsInput = createRecordsUpTo(API_RECORDS_PER_WRITE);
export const apiUpdateRecordsInput = updateRecordsUpTo(API_RECORDS_PER_WRITE);
export const MAX_ACTIVE_API_KEYS = 20;

export const API_ACCESS = ['READ', 'WRITE'] as const;
export type ApiAccess = (typeof API_ACCESS)[number];

export const createApiKeyInput = z.strictObject({
  name,
  access: z.enum(API_ACCESS),
  /** Null for a key that does not expire. */
  expiresInDays: z.number().int().min(1).max(365).nullable(),
});
export type CreateApiKeyInput = z.infer<typeof createApiKeyInput>;

export interface ApiKeySummary {
  id: string;
  name: string;
  /** The first characters of the key. */
  hint: string;
  access: ApiAccess;
  createdAt: string;
  expiresAt: string | null;
  lastUsedAt: string | null;
  revokedAt: string | null;
}

export interface CreatedApiKey extends ApiKeySummary {
  /** The whole key. This is the only time it is shown. */
  key: string;
}

export interface ApiRequestLog {
  id: string;
  keyId: string;
  method: string;
  path: string;
  status: number;
  durationMs: number;
  createdAt: string;
}

export interface ApiActivity {
  /** Requests of the whole workspace today (UTC). */
  usedToday: number;
  dailyLimit: number;
  /** The latest requests to this base, newest first. */
  requests: ApiRequestLog[];
}

/** How many of the twelve columns of a page an element takes. */
export const ELEMENT_WIDTHS = [3, 4, 6, 8, 9, 12] as const;
export type ElementWidth = (typeof ELEMENT_WIDTHS)[number];
export const ELEMENT_HEIGHTS = ['short', 'medium', 'tall'] as const;
export type ElementHeight = (typeof ELEMENT_HEIGHTS)[number];
/** All but "count" need a NUMBER field. */
export const CALCULATIONS = ['count', 'sum', 'average', 'min', 'max'] as const;
export type Calculation = (typeof CALCULATIONS)[number];
export const CHART_SHAPES = ['column', 'bar', 'line', 'donut'] as const;
export type ChartShape = (typeof CHART_SHAPES)[number];
export const DATE_INTERVALS = ['day', 'month', 'year'] as const;
export type DateInterval = (typeof DATE_INTERVALS)[number];
export const MAX_INTERFACES = 50;
export const MAX_PAGES = 50;
export const MAX_ELEMENTS = 40;
export const MAX_PAGE_TEXT = 5000;
/** A chart with more groups than this shows only some of them. */
export const MAX_CHART_GROUPS = 50;
export const RECORDS_PER_ELEMENT = 50;

const onPage = {
  id: idParam,
  title: z
    .string()
    .trim()
    .max(NAME_MAX_LENGTH)
    .regex(/^\P{Cc}*$/u, 'Remove line breaks'),
  width: z.literal([...ELEMENT_WIDTHS]),
};
const fromTable = {
  tableId: idParam,
  /** Which records count. An element that filters by a deleted field shows nothing. */
  filter: recordViewInput.shape.filter,
};
const calculated = { calculation: z.enum(CALCULATIONS), fieldId: idParam.optional() };
const height = z.enum(ELEMENT_HEIGHTS);

const pageElement = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('number'), ...onPage, ...fromTable, ...calculated }),
  z.strictObject({
    type: z.literal('chart'),
    ...onPage,
    ...fromTable,
    ...calculated,
    height,
    shape: z.enum(CHART_SHAPES),
    groupBy: idParam,
    /** For grouping by a DATE field. */
    interval: z.enum(DATE_INTERVALS),
  }),
  z.strictObject({
    type: z.enum(['grid', 'list']),
    ...onPage,
    ...fromTable,
    height,
    sort: recordViewInput.shape.sort,
    /** The shown fields, by name of their IDs: a field that is added later is not shown. */
    fields: z.array(idParam).max(MAX_FIELDS),
    /** Lets members change records on the published page. Visitors with the link never can. */
    editable: z.boolean(),
  }),
  z.strictObject({
    type: z.literal('text'),
    ...onPage,
    text: z.string().max(MAX_PAGE_TEXT),
  }),
]);
export type PageElement = z.infer<typeof pageElement>;
export type ElementType = PageElement['type'];
export type ElementOf<T extends ElementType> = Extract<PageElement, { type: T }>;

const pageContent = z.strictObject({
  elements: z
    .array(pageElement)
    .max(MAX_ELEMENTS)
    .refine(
      (elements) => new Set(elements.map(({ id }) => id)).size === elements.length,
      'Each element needs its own ID',
    ),
});
export type PageContent = z.infer<typeof pageContent>;

export const createPageInput = z.strictObject({ name, content: pageContent.optional() });
export type CreatePageInput = z.infer<typeof createPageInput>;
export const updatePageInput = z
  .strictObject({ name: name.optional(), draft: pageContent.optional() })
  .refine((page) => Object.values(page).some((value) => value !== undefined), 'Nothing to change');
export type UpdatePageInput = z.infer<typeof updatePageInput>;
export const pageOrderInput = z.strictObject({ pageIds: z.array(idParam).max(MAX_PAGES) });
export type PageOrderInput = z.infer<typeof pageOrderInput>;
export const shareInput = z.strictObject({ shared: z.boolean() });
export type ShareInput = z.infer<typeof shareInput>;

export interface PageSummary {
  id: string;
  name: string;
}

export interface InterfaceSummary {
  id: string;
  name: string;
  /** Part of the public link. Null while there is none. */
  shareToken: string | null;
  pages: PageSummary[];
}

export interface PageDetail extends PageSummary {
  interfaceId: string;
  baseId: string;
  draft: PageContent;
  publishedAt: string | null;
  /** Whether the draft differs from what is published. */
  changed: boolean;
}

export const elementDataInput = z.strictObject({
  element: pageElement,
  cursor: listRecordsQuery.shape.cursor,
});
export type ElementDataInput = z.infer<typeof elementDataInput>;

export interface ChartGroup {
  /** Null for records without a value. */
  label: string | null;
  value: number | null;
}

export type ElementData =
  | { kind: 'number'; value: number | null }
  | { kind: 'chart'; groups: ChartGroup[]; more: boolean }
  | { kind: 'records'; fields: Field[]; page: RecordPage }
  /** Something this element needs was deleted, or does not fit. */
  | { kind: 'broken'; reason: string };

/** What a visitor gets to know about an element. Filters and hidden fields stay on the server. */
export type ViewElement =
  | { type: 'number'; id: string; title: string; width: ElementWidth; data: ElementData }
  | {
      type: 'chart';
      id: string;
      title: string;
      width: ElementWidth;
      height: ElementHeight;
      shape: ChartShape;
      data: ElementData;
    }
  | {
      type: 'grid' | 'list';
      id: string;
      title: string;
      width: ElementWidth;
      height: ElementHeight;
      /** Only set for members who may change the records. */
      editIn: string | null;
      data: ElementData;
    }
  | { type: 'text'; id: string; title: string; width: ElementWidth; text: string };

/** The published pages of an interface, and the content of the open one. */
export interface InterfaceView {
  id: string;
  name: string;
  pages: PageSummary[];
  page: (PageSummary & { elements: ViewElement[] }) | null;
}

export const MAX_FORMS = 100;
export const MAX_QUESTIONS = 100;
/** Shorter than in a table, because anyone can send answers. */
export const MAX_ANSWER_LENGTH = 10_000;

export const formContentInput = z.strictObject({
  description: z.string().max(5000),
  /** Shown after an answer was sent. */
  thanks: z.string().max(1000),
  questions: z
    .array(
      z.strictObject({
        fieldId: idParam,
        /** Shown instead of the name of the field, unless it is empty. */
        label: z.string().max(200),
        help: z.string().max(500),
        required: z.boolean(),
      }),
    )
    .max(MAX_QUESTIONS)
    .refine(
      (questions) => new Set(questions.map(({ fieldId }) => fieldId)).size === questions.length,
      'Ask for each field once',
    ),
});
export type FormContent = z.infer<typeof formContentInput>;
export type FormQuestion = FormContent['questions'][number];

export const createFormInput = z.strictObject({ name, tableId: idParam });
export type CreateFormInput = z.infer<typeof createFormInput>;
export const updateFormInput = z
  .strictObject({ name: name.optional(), content: formContentInput.optional() })
  .refine(
    (input) => Object.values(input).some((value) => value !== undefined),
    'Nothing to change',
  );
export type UpdateFormInput = z.infer<typeof updateFormInput>;

export interface FormDetail {
  id: string;
  name: string;
  tableId: string;
  content: FormContent;
  /** Part of the public link. Null while the form is closed. */
  token: string | null;
}

/** What people see who fill in a form. It says nothing else about the table. */
export interface OpenForm {
  name: string;
  description: string;
  thanks: string;
  questions: {
    id: string;
    type: FieldType;
    label: string;
    help: string;
    required: boolean;
    choices: Choice[];
  }[];
}

export const answerInput = z.strictObject({
  values,
  /** People do not see this field, but programs that send spam fill it in. */
  website: z.string().max(1000).optional(),
});
export type AnswerInput = z.infer<typeof answerInput>;

export const WORKSPACE_ROLES = ['OWNER', 'MEMBER'] as const;
export const MAX_MEMBERS = 100;
export const roleInput = z.strictObject({ role: z.enum(WORKSPACE_ROLES) });
export type RoleInput = z.infer<typeof roleInput>;

export interface WorkspaceMember {
  id: string;
  name: string;
  email: string;
  role: WorkspaceRole;
}

export interface WorkspaceTeam {
  members: WorkspaceMember[];
  /** The link to join. Only owners get to see it. */
  invite: { token: string; expiresAt: string } | null;
}

/** What someone sees who opens the link to join. */
export interface InviteSummary {
  workspace: string;
  /** Whether they are in the workspace already. */
  joined: boolean;
}

export const MAX_AUTOMATIONS = 50;
/** How often one automation can run in 24 hours. Also ends loops between programs. */
export const AUTOMATION_RUNS_PER_DAY = 1000;
export const RECORDS_PER_RUN = 100;

export const AUTOMATION_EVENTS = ['created', 'changed', 'deleted'] as const;
export type AutomationEvent = (typeof AUTOMATION_EVENTS)[number];

export const automationSettingsInput = z.strictObject({
  event: z.enum(AUTOMATION_EVENTS),
  /** For "changed": only when one of these fields changes. Empty for any field. */
  fieldIds: z.array(idParam).max(MAX_FIELDS),
  /** Only for records that match. */
  filter: recordViewInput.shape.filter,
  /** Where the records are sent. Can be empty while the automation is off. */
  url: z.union([
    z.literal(''),
    z.url({ protocol: /^https?$/, error: 'Enter an address that starts with https://' }).max(2000),
  ]),
});
export type AutomationSettings = z.infer<typeof automationSettingsInput>;

export const createAutomationInput = z.strictObject({ name, tableId: idParam });
export type CreateAutomationInput = z.infer<typeof createAutomationInput>;
export const updateAutomationInput = z
  .strictObject({
    name: name.optional(),
    enabled: z.boolean().optional(),
    settings: automationSettingsInput.optional(),
  })
  .refine(
    (input) => Object.values(input).some((value) => value !== undefined),
    'Nothing to change',
  );
export type UpdateAutomationInput = z.infer<typeof updateAutomationInput>;

/** Sends records to another program when they change. */
export interface AutomationDetail {
  id: string;
  name: string;
  tableId: string;
  enabled: boolean;
  settings: AutomationSettings;
  /** Proves to the receiver that a request comes from here. */
  secret: string;
  /** Whether it was turned off because it failed too often. */
  stopped: boolean;
}

export interface AutomationRun {
  id: string;
  event: AutomationEvent;
  test: boolean;
  recordCount: number;
  /** A run that failed is WAITING until it was tried for the last time. */
  status: 'WAITING' | 'DONE' | 'FAILED';
  attempts: number;
  /** When it is tried next. */
  nextAttemptAt: string | null;
  /** The HTTP status of the last answer. */
  answer: number | null;
  /** What went wrong the last time. */
  problem: string | null;
  createdAt: string;
}

/** The Claude models that a workspace can use. The first one is the default. */
export const AI_MODELS = ['claude-opus-5-6', 'claude-sonnet-5-6', 'claude-haiku-5-5'] as const;
export type AiModel = (typeof AI_MODELS)[number];

export const connectAiInput = z.strictObject({
  /** Leave it out to keep the key that is there. */
  key: z
    .string()
    .trim()
    .max(500)
    .regex(/^sk-ant-[\w-]+$/, 'A key for the Claude API starts with sk-ant-')
    .optional(),
  model: z.enum(AI_MODELS),
});
export type ConnectAiInput = z.infer<typeof connectAiInput>;

/** How a workspace uses Claude, with a key of its own. */
export interface AiSettings {
  /** Null while there is no key. */
  connection: {
    model: AiModel;
    /** The end of the key. Only owners get to see it. */
    hint: string | null;
  } | null;
  canChange: boolean;
}

export const MAX_PROMPT_LENGTH = 2000;
const prompt = (missing: string) => z.string().trim().min(1, missing).max(MAX_PROMPT_LENGTH);

export const planInput = z.strictObject({
  description: prompt('Describe what you want to keep track of'),
});
export type PlanInput = z.infer<typeof planInput>;

/** A table to create, with some records to start from. */
export interface TablePlan {
  name: string;
  /** Those after "Name", which every table has. */
  fields: { name: string; type: FieldType; choices?: string[] }[];
  /** "Name" first, then a value for each field. Choices are given by name. */
  rows: CellValue[][];
}

export interface BasePlan {
  name: string;
  tables: TablePlan[];
}

/** Few enough to be answered within a minute. */
export const RECORDS_PER_FILL = 10;
export const fillInput = z.strictObject({
  fieldId: idParam,
  instruction: prompt('Say what belongs in the cells'),
  /** All that Claude gets to see of the records. */
  readFieldIds: z.array(idParam).min(1, 'Choose a field for Claude to read').max(MAX_FIELDS),
  recordIds: z.array(idParam).min(1).max(RECORDS_PER_FILL),
});
export type FillInput = z.infer<typeof fillInput>;

/** The records that Claude has a value for. Nothing is saved yet. */
export interface FilledCells {
  cells: { id: string; value: CellValue }[];
}
