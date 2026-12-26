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

export const FIELD_TYPES = ['TEXT', 'NUMBER', 'DATE', 'CHECKBOX', 'SELECT'] as const;
export type FieldType = (typeof FIELD_TYPES)[number];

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
 * TEXT: string, NUMBER: number, DATE: "2026-12-31", CHECKBOX: boolean, SELECT: choice ID.
 * Empty cells are null.
 */
export type CellValue = string | number | boolean | null;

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

/** How a grid looks. It does not change which records are found. */
export const viewLayoutInput = z.strictObject({
  hidden: z.array(idParam).max(MAX_FIELDS).optional(),
  rowHeight: z.enum(ROW_HEIGHTS).optional(),
  /** Records with the same value in this field are shown together. */
  groupBy: idParam.optional(),
  /** Records get the colour of their choice in this SELECT field. */
  colorBy: idParam.optional(),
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

export const queryRecordsInput = listRecordsQuery.extend(recordViewInput.shape);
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
