import {
  canSort,
  needsValue,
  operatorsOf,
  valueTypeOf,
  type Field,
  type FilterCondition,
  type RecordQuery,
  type RecordView,
} from '@gridbase/shared';
import { BadRequestException } from '@nestjs/common';
import { sql, type RawBuilder, type SqlBool } from 'kysely';
import { z } from 'zod';
import { choiceOf, dateValue, timeValue } from './field-values.js';
import { COMPARED_DIGITS, type TableSql } from './table-sql.js';

type Condition = RawBuilder<SqlBool>;

const all = (conditions: Condition[]): Condition =>
  conditions.length > 0 ? sql`(${sql.join(conditions, sql` and `)})` : sql`true`;
const any = (conditions: Condition[]): Condition =>
  conditions.length > 0 ? sql`(${sql.join(conditions, sql` or `)})` : sql`false`;

/**
 * How long the SQL of a filter and of a sort order may get. Building it takes time too, and Postgres
 * takes no more than 65,535 values at once.
 */
const MAX_FILTER_SIZE = 15_000;
const MAX_SORT_SIZE = 2000;

function limitSize(table: TableSql, fields: Field[], max: number) {
  if (table.sizeOf(fields) > max) {
    throw new BadRequestException(
      'These fields build on too long calculations. Use fewer of them.',
    );
  }
}

/** Matches records that fit the search, the filter and the range of dates. */
export function matching(
  table: TableSql,
  { search, filter, within, timeZone = 'UTC' }: RecordQuery,
): Condition {
  const filtered = filter?.conditions.map(({ fieldId }) => findField(table, fieldId)) ?? [];
  limitSize(table, [...(search ? table.fields : []), ...filtered], MAX_FILTER_SIZE);
  const conditions: Condition[] = [];
  if (search) {
    conditions.push(any(table.fields.flatMap((field) => hasText(table, field, search, timeZone))));
  }
  if (filter && filter.conditions.length > 0) {
    const parts = filter.conditions.map((condition) => compare(table, condition));
    conditions.push(filter.match === 'any' ? any(parts) : all(parts));
  }
  if (within) conditions.push(inRange(table, within));
  return all(conditions);
}

/** Case is ignored, and % and _ have no special meaning. */
const pattern = (text: string) => text.replaceAll(/[\\%_]/g, String.raw`\$&`);

function hasText(table: TableSql, field: Field, text: string, timeZone: string): Condition[] {
  const type = valueTypeOf(field);
  const like = sql`ilike ${`%${pattern(text)}%`}`;
  switch (type) {
    case 'CHECKBOX':
    case 'BUTTON':
      return [];
    case 'SELECT':
    case 'MULTISELECT': {
      const wanted = text.toLowerCase();
      const ids = field.choices
        .filter(({ name }) => name.toLowerCase().includes(wanted))
        .map(({ id }) => id);
      if (ids.length === 0) return [];
      return type === 'SELECT'
        ? [sql`${table.cell(field)} = any(${ids}::text[])`]
        : [sql`${table.cell(field)} && ${ids}::text[]`];
    }
    case 'DATETIME':
      return [
        sql`to_char(${table.value(field)} at time zone ${timeZone}, 'YYYY-MM-DD HH24:MI') ${like}`,
      ];
    default:
      return [sql`${table.text(field)} ${like}`];
  }
}

function inRange(table: TableSql, { fieldId, from, to }: NonNullable<RecordQuery['within']>) {
  const field = findField(table, fieldId);
  const value = table.value(field);
  switch (valueTypeOf(field)) {
    case 'DATE':
      return sql<SqlBool>`${value} between ${dateOf(field, from)}::date and ${dateOf(field, to)}::date`;
    case 'DATETIME':
      // A day more on both sides: what belongs to a day depends on the time zone of the reader.
      return sql<SqlBool>`${value} between ${dateOf(field, from)}::date - interval '1 day'
        and ${dateOf(field, to)}::date + interval '2 days'`;
    default:
      throw new BadRequestException(`${field.name}: This field has no dates`);
  }
}

const dateOf = (field: Field, date: string) => read(field, dateValue, date);

const symbols = { gt: sql`>`, gte: sql`>=`, lt: sql`<`, lte: sql`<=` };

function compare(table: TableSql, { fieldId, operator, value }: FilterCondition): Condition {
  const field = findField(table, fieldId);
  // Its cells are empty only because they cannot be worked out, which is no reason to match.
  if (field.result?.problem) return sql`false`;
  if (!operatorsOf(field).includes(operator)) {
    throw new BadRequestException(`${field.name}: "${operator}" does not work for this field type`);
  }
  if (!needsValue(operator)) {
    if (value !== undefined) {
      throw new BadRequestException(`${field.name}: "${operator}" takes no value`);
    }
    const empty = table.isEmpty(field);
    return operator === 'isEmpty' ? empty : sql`not (${empty})`;
  }

  // An empty cell is not the wanted value, so "not" conditions include it.
  switch (operator) {
    case 'contains':
      return contains(table, field, value);
    case 'notContains':
      return sql`(${contains(table, field, value)}) is not true`;
    case 'is':
      return equals(table, field, value);
    case 'isNot':
      return sql`(${equals(table, field, value)}) is not true`;
    default: {
      const { by, wanted } = comparable(table, field, value);
      return sql`${by} ${symbols[operator as keyof typeof symbols]} ${wanted}`;
    }
  }
}

function contains(table: TableSql, field: Field, value: unknown): Condition {
  if (valueTypeOf(field) === 'MULTISELECT') {
    return sql`${read(field, choiceOf(field), value)} = any(${table.cell(field)})`;
  }
  return sql`${table.text(field)} ilike ${`%${pattern(read(field, someText, value))}%`}`;
}

function equals(table: TableSql, field: Field, value: unknown): Condition {
  switch (valueTypeOf(field)) {
    case 'TEXT':
      return sql`${table.text(field)} ilike ${pattern(read(field, someText, value))}`;
    case 'REFERENCE':
      return table.pointsTo(field, read(field, someText, value));
    default: {
      const { by, wanted } = comparable(table, field, value);
      return sql`${by} = ${wanted}`;
    }
  }
}

/** What a cell is compared by, and the given value in the same type. */
function comparable(table: TableSql, field: Field, value: unknown) {
  const by = comparedBy(table, field);
  switch (valueTypeOf(field)) {
    case 'NUMBER': {
      const number = read(field, z.number(), value);
      return {
        by,
        wanted:
          field.type === 'NUMBER'
            ? sql`${number}::double precision`
            : sql`round(${String(number)}::numeric, ${sql.lit(COMPARED_DIGITS)})`,
      };
    }
    case 'DATE':
      return { by, wanted: sql`${read(field, dateValue, value)}::date` };
    case 'DATETIME':
      return { by, wanted: sql`${read(field, timeValue, value)}::timestamptz` };
    case 'CHECKBOX':
      return { by, wanted: sql`${read(field, z.boolean(), value)}::boolean` };
    default:
      return { by, wanted: sql`${read(field, choiceOf(field), value)}::text` };
  }
}

/**
 * Numbers that people typed are compared as they are stored, which is fast. Calculated ones have
 * more digits than anybody sees, such as 0.33333333333333333333.
 */
function comparedBy(table: TableSql, field: Field): RawBuilder<unknown> {
  if (field.type === 'NUMBER') return table.cell(field);
  const value = table.value(field);
  return valueTypeOf(field) === 'NUMBER'
    ? sql`round(${value}, ${sql.lit(COMPARED_DIGITS)})`
    : value;
}

const NO_VALUE = 'Enter a value to compare with';
const someText = z
  .string(NO_VALUE)
  .min(1, NO_VALUE)
  .refine((text) => !text.includes('\0'), 'Contains a character that is never found');

function read<T>(field: Field, schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value ?? undefined);
  if (result.success) return result.data;
  const reason = value === undefined ? NO_VALUE : result.error.issues[0]!.message;
  throw new BadRequestException(`${field.name}: ${reason}`);
}

function findField(table: TableSql, fieldId: string): Field {
  const field = table.fields.find(({ id }) => id === fieldId);
  if (!field) throw new BadRequestException(`Unknown field: ${fieldId}`);
  return field;
}

/** Longer texts that start the same keep the order they were created in. */
const SORTED_TEXT_LENGTH = 100;

interface SortKey {
  /** What records are sorted by. Also returned with each row, for the cursor. */
  expression: RawBuilder<unknown>;
  /** The same, for ORDER BY. */
  order: RawBuilder<unknown>;
  value: z.ZodType<string | number | boolean | null>;
  /** Matches rows that come after `value` in this key alone. */
  after: (value: unknown) => Condition;
  equals: (value: unknown) => Condition;
}

export function sortKeys(table: TableSql, sort: RecordView['sort'] = []): SortKey[] {
  limitSize(
    table,
    sort.map(({ fieldId }) => findField(table, fieldId)),
    MAX_SORT_SIZE,
  );
  return sort.map(({ fieldId, direction }) => {
    const field = findField(table, fieldId);
    if (!canSort(field)) throw new BadRequestException(`${field.name}: This cannot be sorted`);
    let compared = comparedBy(table, field);
    let expression = compared;
    let type: RawBuilder<unknown>;
    let value: z.ZodType<string | number | boolean>;
    switch (valueTypeOf(field)) {
      case 'NUMBER':
        if (field.type === 'NUMBER') {
          type = sql`double precision`;
          value = z.number();
        } else {
          expression = sql`${compared}::text`;
          type = sql`numeric`;
          value = z.string().regex(/^-?\d{1,1000}(\.\d{1,20})?$/);
        }
        break;
      case 'DATE':
        expression = sql`to_char(${compared}, 'YYYY-MM-DD')`;
        type = sql`date`;
        value = dateValue;
        break;
      case 'DATETIME':
        expression = sql`to_char(${compared} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
        type = sql`timestamptz`;
        value = z.iso.datetime({ precision: 6 }).refine((time) => !time.startsWith('0000'));
        break;
      case 'CHECKBOX':
        type = sql`boolean`;
        value = z.boolean();
        break;
      case 'SELECT':
        // In the order in which the choices are listed.
        compared = sql`array_position(${field.choices.map(({ id }) => id)}::text[], ${compared})`;
        expression = compared;
        type = sql`int`;
        value = z.int32();
        break;
      default:
        expression = sql`left(${table.text(field)}, ${sql.lit(SORTED_TEXT_LENGTH)})`;
        // Sorts "item 2" before "item 10", and "apple" next to "Apple".
        compared = sql`${expression} collate data.natural`;
        type = sql`text`;
        value = z.string().refine((text) => !text.includes('\0'));
    }
    const symbol = direction === 'asc' ? sql`>` : sql`<`;
    return {
      expression,
      order: sql`${compared} ${sql.raw(direction)} nulls last`,
      value: value.nullable(),
      // Empty cells come last, so nothing comes after them.
      after: (last) =>
        last === null
          ? sql`false`
          : sql`(${compared} ${symbol} ${last}::${type} or ${compared} is null)`,
      equals: (last) =>
        last === null ? sql`${compared} is null` : sql`${compared} = ${last}::${type}`,
    };
  });
}

interface Position {
  values: unknown[];
  seq: string;
}

/**
 * Where a page ended: the sort values of its last record and its `seq`. The next page starts
 * after them, so records that are added or deleted meanwhile do not shift it.
 */
export function toCursor(keys: SortKey[], row: Record<string, unknown> & { seq: string }): string {
  const values = keys.map((_, index) => row[`sort_${index}`]);
  return Buffer.from(JSON.stringify([row.seq, ...values])).toString('base64url');
}

const cursorContent = z.tuple([z.string().regex(/^\d{1,18}$/)], z.unknown());

export function readCursor(keys: SortKey[], cursor: string): Position {
  try {
    const [seq, ...values] = cursorContent.parse(
      JSON.parse(Buffer.from(cursor, 'base64url').toString()),
    );
    // A cursor only fits the sort order it was made for.
    if (values.length !== keys.length) throw new Error('Different sort order');
    return { seq, values: keys.map(({ value }, index) => value.parse(values[index])) };
  } catch {
    throw new BadRequestException('Invalid cursor');
  }
}

/** Matches records after the given position: first by the sort keys, then by `seq`. */
export function afterCursor(keys: SortKey[], { values, seq }: Position): Condition {
  const equal = keys.map((key, index) => key.equals(values[index]));
  return any([
    ...keys.map((key, index) => all([...equal.slice(0, index), key.after(values[index])])),
    all([...equal, sql`seq > ${seq}::bigint`]),
  ]);
}
