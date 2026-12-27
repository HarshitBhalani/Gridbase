import { z } from 'zod';
import { idParam, nameText, personId } from './common.js';

/** Types whose cells people and programs fill in. */
export const FILLED_TYPES = [
  'TEXT',
  'NUMBER',
  'DATE',
  'DATETIME',
  'CHECKBOX',
  'SELECT',
  'MULTISELECT',
  'USER',
  'FILES',
  'LINK',
] as const;
/** Types whose cells the server works out by itself. Nobody can change them. */
export const COMPUTED_TYPES = [
  'FORMULA',
  'ROLLUP',
  'LOOKUP',
  'BUTTON',
  'AUTONUMBER',
  'CREATED_AT',
  'UPDATED_AT',
  'CREATED_BY',
  'UPDATED_BY',
] as const;
export const FIELD_TYPES = [...FILLED_TYPES, ...COMPUTED_TYPES] as const;
export type FieldType = (typeof FIELD_TYPES)[number];
export type ComputedType = (typeof COMPUTED_TYPES)[number];
export const isComputed = (type: FieldType): type is ComputedType =>
  (COMPUTED_TYPES as readonly FieldType[]).includes(type);

/** In a base. */
export const MAX_TABLES = 200;
export const MAX_FIELDS = 200;
export const MAX_CHOICES = 200;
export const MAX_TEXT_LENGTH = 100_000;
export const DEFAULT_FIELD_WIDTH = 200;
export const MIN_FIELD_WIDTH = 60;
export const MAX_FIELD_WIDTH = 1000;
export const MAX_DECIMALS = 8;
export const DEFAULT_RATING = 5;
export const MAX_RATING = 10;
export const MAX_FORMULA_LENGTH = 5000;
/** A cell shows up to this many linked records. Those beyond are kept, but not shown. */
export const LINKS_PER_CELL = 200;

/** What a TEXT field holds. It changes how the text is shown, not what can be entered. */
export const TEXT_FORMATS = ['email', 'url', 'phone', 'barcode'] as const;
export type TextFormat = (typeof TEXT_FORMATS)[number];
/**
 * What a number stands for. Percentages are kept as fractions (0.25 is 25%), durations in seconds,
 * and ratings from 1 to the highest one.
 */
export const NUMBER_FORMATS = ['currency', 'percent', 'duration', 'rating'] as const;
export type NumberFormat = (typeof NUMBER_FORMATS)[number];

/** All but "count" need a field with numbers. "min" and "max" also work with dates. */
export const CALCULATIONS = ['count', 'sum', 'average', 'min', 'max'] as const;
export type Calculation = (typeof CALCULATIONS)[number];

/** One option of a SELECT or MULTISELECT field. Records store its ID, so it can be renamed freely. */
export interface Choice {
  id: string;
  name: string;
}

export const fieldOptionsInput = z.strictObject({
  /** TEXT, and all types that can hold a number. */
  format: z.enum([...TEXT_FORMATS, ...NUMBER_FORMATS]).optional(),
  /** How many digits after the point are shown. As many as there are, if it is left out. */
  decimals: z.number().int().min(0).max(MAX_DECIMALS).optional(),
  /** For the format "currency", such as "INR". */
  currency: z
    .string()
    .regex(/^[A-Z]{3}$/, 'Use a currency code like INR')
    .optional(),
  /** For the format "rating": the highest one. */
  max: z.number().int().min(1).max(MAX_RATING).optional(),
  /** LINK: whose records can be chosen. Cannot be changed later. */
  tableId: idParam.optional(),
  /** LINK: one record per cell. */
  single: z.boolean().optional(),
  /** LOOKUP and ROLLUP: the LINK field of the same table that leads to the other records. */
  linkId: idParam.optional(),
  /** LOOKUP and ROLLUP: the field of those records that is read. Not needed for "count". */
  sourceId: idParam.optional(),
  /** ROLLUP */
  calculation: z.enum(CALCULATIONS).optional(),
  /** FORMULA, and the address that a BUTTON opens. Fields are in braces, by name or ID. */
  formula: z.string().trim().min(1, 'Enter a formula').max(MAX_FORMULA_LENGTH).optional(),
  /** What is written on a BUTTON. */
  label: z.string().trim().min(1, 'Enter a label').max(50).optional(),
});
export type FieldOptionsInput = z.infer<typeof fieldOptionsInput>;

export interface FieldOptions extends FieldOptionsInput {
  /** LINK: the field of the other table that shows the same links from there. */
  inverseId?: string;
}

export const RESULT_TYPES = ['TEXT', 'NUMBER', 'DATE', 'DATETIME', 'CHECKBOX'] as const;
export type ResultType = (typeof RESULT_TYPES)[number];

/** What a FORMULA or ROLLUP comes out as, and what the entries of a LOOKUP are. */
export interface FieldResult {
  type: ResultType;
  /** How numbers are shown: those of the field itself, or else those of the field it reads. */
  options: Pick<FieldOptions, 'format' | 'decimals' | 'currency' | 'max'>;
  /** Why it does not work any more, for example because a field was deleted. All cells are empty. */
  problem?: string;
}

export interface Field {
  id: string;
  name: string;
  type: FieldType;
  /** Column width in pixels. */
  width: number;
  /** Empty unless the type is SELECT or MULTISELECT. */
  choices: Choice[];
  options: FieldOptions;
  /** Only for FORMULA, ROLLUP and LOOKUP. */
  result?: FieldResult;
}

const TEXTS = new Set<string>(TEXT_FORMATS);
const NUMBER_OPTIONS = ['format', 'decimals', 'currency', 'max'] as const;
const ALLOWED: Record<FieldType, readonly (keyof FieldOptionsInput)[]> = {
  TEXT: ['format'],
  NUMBER: NUMBER_OPTIONS,
  DATE: [],
  DATETIME: [],
  CHECKBOX: [],
  SELECT: [],
  MULTISELECT: [],
  USER: [],
  FILES: [],
  LINK: ['tableId', 'single'],
  FORMULA: ['formula', ...NUMBER_OPTIONS],
  ROLLUP: ['linkId', 'sourceId', 'calculation', ...NUMBER_OPTIONS],
  LOOKUP: ['linkId', 'sourceId'],
  BUTTON: ['label', 'formula'],
  AUTONUMBER: [],
  CREATED_AT: [],
  UPDATED_AT: [],
  CREATED_BY: [],
  UPDATED_BY: [],
};

/** Says what is wrong with the options of a field, apart from what only the server can know. */
export function optionsProblem(type: FieldType, options: FieldOptionsInput): string | undefined {
  const given = Object.entries(options).filter(([, value]) => value !== undefined);
  const wrong = given.find(([key]) => !(ALLOWED[type] as readonly string[]).includes(key));
  if (wrong) return `A ${type} field has no option "${wrong[0]}"`;
  const { format, currency, max } = options;
  if (format && TEXTS.has(format) !== (type === 'TEXT')) {
    return `A ${type} field cannot have the format "${format}"`;
  }
  if (format === 'currency' && !currency) return 'Choose a currency';
  if (currency && format !== 'currency') return 'Only the format "currency" has a currency';
  if (max !== undefined && format !== 'rating') return 'Only the format "rating" has a maximum';
  switch (type) {
    case 'LINK':
      return options.tableId ? undefined : 'Choose the table to link to';
    case 'LOOKUP':
      if (!options.linkId) return 'Choose a field with linked records';
      return options.sourceId ? undefined : 'Choose the field to show';
    case 'ROLLUP':
      if (!options.linkId) return 'Choose a field with linked records';
      if (!options.calculation) return 'Choose what to calculate';
      return options.sourceId || options.calculation === 'count'
        ? undefined
        : 'Choose the field to calculate with';
    case 'FORMULA':
      return options.formula ? undefined : 'Enter a formula';
    case 'BUTTON':
      if (!options.label) return 'Enter a label';
      return options.formula ? undefined : 'Enter the address to open';
    default:
      return undefined;
  }
}

const uniqueNames = (choices: { name: string }[]) =>
  new Set(choices.map((choice) => choice.name.toLowerCase())).size === choices.length;
const UNIQUE_CHOICES = 'Choices need different names';
export const hasChoices = (type: FieldType) => type === 'SELECT' || type === 'MULTISELECT';

export const createFieldInput = z
  .strictObject({
    name: nameText,
    type: z.enum(FIELD_TYPES),
    choices: z
      .array(z.strictObject({ name: nameText }))
      .max(MAX_CHOICES)
      .refine(uniqueNames, UNIQUE_CHOICES)
      .default([]),
    options: fieldOptionsInput.default({}),
    /** LINK: the name of the field that is added to the other table. */
    inverseName: nameText.optional(),
  })
  .refine((field) => hasChoices(field.type) || field.choices.length === 0, {
    path: ['choices'],
    message: 'Only a SELECT or MULTISELECT field has choices',
  })
  .superRefine(({ type, options }, context) => {
    const message = optionsProblem(type, options);
    if (message) context.addIssue({ code: 'custom', path: ['options'], message });
  });
export type CreateFieldInput = z.input<typeof createFieldInput>;

/**
 * `choices` replaces the whole list: keep a choice by sending its ID, add one by leaving it out.
 * `options` replaces all options, too.
 */
export const updateFieldInput = z
  .strictObject({
    name: nameText.optional(),
    width: z.number().int().min(MIN_FIELD_WIDTH).max(MAX_FIELD_WIDTH).optional(),
    choices: z
      .array(z.strictObject({ id: idParam.optional(), name: nameText }))
      .max(MAX_CHOICES)
      .refine(uniqueNames, UNIQUE_CHOICES)
      .optional(),
    options: fieldOptionsInput.optional(),
  })
  .refine(
    (field) => Object.values(field).some((value) => value !== undefined),
    'Nothing to change',
  );
export type UpdateFieldInput = z.infer<typeof updateFieldInput>;

/** All field IDs of a table in their new order. */
export const fieldOrderInput = z.strictObject({ fieldIds: z.array(idParam).max(MAX_FIELDS) });
export type FieldOrderInput = z.infer<typeof fieldOrderInput>;

/** A record or a person that a cell points to. Only the ID counts when a cell is changed. */
export interface Reference {
  id: string;
  name: string;
}

/** A file in a cell. Only the ID counts when a cell is changed. */
export interface Attachment extends Reference {
  /** Known for images and PDFs, "application/octet-stream" for everything else. */
  type: string;
  /** In bytes. */
  size: number;
  /** For people without a login. Works for a few hours. */
  url?: string;
}

/**
 * TEXT: string, NUMBER: number, DATE: "2026-12-31", DATETIME: "2026-12-31T09:30:00.000Z",
 * CHECKBOX: boolean, SELECT: choice ID, MULTISELECT: choice IDs, USER: a person,
 * FILES and LINK: a list. FORMULA and ROLLUP hold what `result` says, and LOOKUP a list of that.
 * Lists are never empty: empty cells are null.
 */
export type CellValue =
  | string
  | number
  | boolean
  | null
  | Reference
  | Reference[]
  | Attachment[]
  | (string | number | boolean)[];

/** Cells can hold lists and objects, so `===` is not enough. */
export const sameValue = (a: CellValue | undefined, b: CellValue | undefined) =>
  a === b || JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** The empty cell of a field. */
export const emptyValue = (type: FieldType) => (type === 'CHECKBOX' ? false : null);

export const MAX_FILES_PER_CELL = 20;
/** The types that browsers can show and that cannot contain a program. */
export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif'];

/**
 * What decides how a field is compared, sorted and shown. REFERENCE stands for records and people,
 * LIST for the entries of a LOOKUP.
 */
export type ValueType =
  ResultType | 'SELECT' | 'MULTISELECT' | 'REFERENCE' | 'LIST' | 'FILES' | 'BUTTON';

export function valueTypeOf({ type, result }: Pick<Field, 'type' | 'result'>): ValueType {
  switch (type) {
    case 'FORMULA':
    case 'ROLLUP':
      return result?.type ?? 'TEXT';
    case 'AUTONUMBER':
      return 'NUMBER';
    case 'CREATED_AT':
    case 'UPDATED_AT':
      return 'DATETIME';
    case 'LINK':
    case 'USER':
    case 'CREATED_BY':
    case 'UPDATED_BY':
      return 'REFERENCE';
    case 'LOOKUP':
      return 'LIST';
    default:
      return type;
  }
}

/** The options that say how the numbers of a field are shown. */
export const numberOptionsOf = ({ options, result }: Pick<Field, 'options' | 'result'>) =>
  result?.options ?? options;

/** Files and buttons have no order and no groups. */
export const canSort = (field: Pick<Field, 'type' | 'result'>) =>
  !['FILES', 'BUTTON'].includes(valueTypeOf(field));

/**
 * What each kind of value can be compared with. Text ignores upper and lower case. For REFERENCE,
 * "contains" looks for a text in the names, and "is" for the ID of a record or person.
 */
export const FILTER_OPERATORS = {
  TEXT: ['contains', 'notContains', 'is', 'isNot', 'isEmpty', 'isNotEmpty'],
  NUMBER: ['is', 'isNot', 'gt', 'gte', 'lt', 'lte', 'isEmpty', 'isNotEmpty'],
  DATE: ['is', 'isNot', 'gt', 'gte', 'lt', 'lte', 'isEmpty', 'isNotEmpty'],
  DATETIME: ['gt', 'gte', 'lt', 'lte', 'isEmpty', 'isNotEmpty'],
  CHECKBOX: ['is'],
  SELECT: ['is', 'isNot', 'isEmpty', 'isNotEmpty'],
  MULTISELECT: ['contains', 'notContains', 'isEmpty', 'isNotEmpty'],
  REFERENCE: ['contains', 'notContains', 'is', 'isNot', 'isEmpty', 'isNotEmpty'],
  LIST: ['contains', 'notContains', 'isEmpty', 'isNotEmpty'],
  FILES: ['isNotEmpty', 'isEmpty'],
  BUTTON: [],
} as const satisfies Record<ValueType, readonly string[]>;
export type FilterOperator = (typeof FILTER_OPERATORS)[ValueType][number];

export const operatorsOf = (field: Pick<Field, 'type' | 'result'>): readonly FilterOperator[] =>
  FILTER_OPERATORS[valueTypeOf(field)];

/** False for operators that only look at whether a cell is empty. */
export const needsValue = (operator: FilterOperator) =>
  operator !== 'isEmpty' && operator !== 'isNotEmpty';

/** For a cell that points to people or records. */
export const referenceInput = z.object({ id: z.union([idParam, personId]) });

/** A field that is not part of a table, to read or show values with. */
export const blankField = (type: FieldType, choices: Choice[] = []): Field => ({
  id: '',
  name: '',
  type,
  width: 0,
  choices,
  options: {},
});
