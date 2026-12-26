import {
  FILTER_OPERATORS,
  needsValue,
  type CellValue,
  type Field,
  type FilterCondition,
  type FilterOperator,
  type RecordQuery,
  type RecordView,
} from '@gridbase/shared';
import { BadRequestException } from '@nestjs/common';
import { sql, type RawBuilder, type SqlBool } from 'kysely';
import { z } from 'zod';
import { valueSchema } from './field-values.js';

type Condition = RawBuilder<SqlBool>;

const all = (conditions: Condition[]): Condition =>
  conditions.length > 0 ? sql`(${sql.join(conditions, sql` and `)})` : sql`true`;
const any = (conditions: Condition[]): Condition =>
  conditions.length > 0 ? sql`(${sql.join(conditions, sql` or `)})` : sql`false`;

/** Matches records that fit the search, the filter and the range of dates. */
export function matching(fields: Field[], { search, filter, within }: RecordQuery): Condition {
  const conditions: Condition[] = [];
  if (search) conditions.push(any(fields.flatMap((field) => containsText(field, search))));
  if (filter && filter.conditions.length > 0) {
    const parts = filter.conditions.map((condition) => compare(fields, condition));
    conditions.push(filter.match === 'any' ? any(parts) : all(parts));
  }
  if (within) {
    const { fieldId, from, to } = within;
    conditions.push(
      compare(fields, { fieldId, operator: 'gte', value: from }),
      compare(fields, { fieldId, operator: 'lte', value: to }),
    );
  }
  return all(conditions);
}

/** Case is ignored, and % and _ have no special meaning. */
const pattern = (text: string) => text.replaceAll(/[\\%_]/g, String.raw`\$&`);

function containsText(field: Field, text: string): Condition[] {
  const column = sql.ref(field.id);
  const like = `%${pattern(text)}%`;
  switch (field.type) {
    case 'TEXT':
      return [sql`${column} ilike ${like}`];
    case 'NUMBER':
      return [sql`${column}::text ilike ${like}`];
    case 'DATE':
      return [sql`to_char(${column}, 'YYYY-MM-DD') like ${like}`];
    case 'SELECT': {
      const wanted = text.toLowerCase();
      const ids = field.choices
        .filter(({ name }) => name.toLowerCase().includes(wanted))
        .map(({ id }) => id);
      return ids.length > 0 ? [sql`${column} = any(${ids}::text[])`] : [];
    }
    case 'FILES':
      return [sql`jsonb_path_query_array(${column}, '$[*].name')::text ilike ${like}`];
    case 'CHECKBOX':
      return [];
  }
}

const symbols = { gt: sql`>`, gte: sql`>=`, lt: sql`<`, lte: sql`<=` };

function compare(fields: Field[], { fieldId, operator, value }: FilterCondition): Condition {
  const field = findField(fields, fieldId);
  const allowed: readonly FilterOperator[] = FILTER_OPERATORS[field.type];
  if (!allowed.includes(operator)) {
    throw new BadRequestException(`${field.name}: "${operator}" does not work for this field type`);
  }
  const column = sql.ref(field.id);
  if (!needsValue(operator)) {
    if (value !== undefined) {
      throw new BadRequestException(`${field.name}: "${operator}" takes no value`);
    }
    return operator === 'isEmpty' ? sql`${column} is null` : sql`${column} is not null`;
  }

  const result = valueSchema(field).safeParse(value);
  if (!result.success || result.data === null) {
    const reason = result.error?.issues[0]?.message ?? 'Enter a value to compare with';
    throw new BadRequestException(`${field.name}: ${reason}`);
  }
  const wanted = cast(field, result.data);
  // An empty cell is not the wanted value, so "not" conditions include it.
  switch (operator) {
    case 'contains':
      return sql`${column} ilike ${`%${pattern(String(value))}%`}`;
    case 'notContains':
      return sql`${column} ilike ${`%${pattern(String(value))}%`} is not true`;
    case 'is':
    case 'isNot': {
      const same =
        field.type === 'TEXT'
          ? sql`${column} ilike ${pattern(String(value))}`
          : sql`${column} = ${wanted}`;
      return operator === 'is' ? sql`${same}` : sql`(${same}) is not true`;
    }
    default:
      return sql`${column} ${symbols[operator as keyof typeof symbols]} ${wanted}`;
  }
}

function cast(field: Field, value: CellValue) {
  switch (field.type) {
    case 'NUMBER':
      return sql`${value}::double precision`;
    case 'DATE':
      return sql`${value}::date`;
    case 'CHECKBOX':
      return sql`${value}::boolean`;
    default:
      return sql`${value}::text`;
  }
}

function findField(fields: Field[], fieldId: string): Field {
  const field = fields.find(({ id }) => id === fieldId);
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

export function sortKeys(fields: Field[], sort: RecordView['sort'] = []): SortKey[] {
  return sort.map(({ fieldId, direction }) => {
    const field = findField(fields, fieldId);
    const column = sql.ref(field.id);
    let expression: RawBuilder<unknown>;
    let compared: RawBuilder<unknown>;
    let type: RawBuilder<unknown>;
    let value: z.ZodType<string | number | boolean>;
    switch (field.type) {
      case 'TEXT':
        expression = sql`left(${column}, ${sql.lit(SORTED_TEXT_LENGTH)})`;
        // Sorts "item 2" before "item 10", and "apple" next to "Apple".
        compared = sql`${expression} collate data.natural`;
        type = sql`text`;
        value = z.string();
        break;
      case 'NUMBER':
        compared = expression = sql`${column}`;
        type = sql`double precision`;
        value = z.number();
        break;
      case 'DATE':
        expression = sql`to_char(${column}, 'YYYY-MM-DD')`;
        compared = sql`${column}`;
        type = sql`date`;
        value = z.iso.date();
        break;
      case 'CHECKBOX':
        compared = expression = sql`${column}`;
        type = sql`boolean`;
        value = z.boolean();
        break;
      case 'SELECT':
        // In the order in which the choices are listed.
        compared =
          expression = sql`array_position(${field.choices.map(({ id }) => id)}::text[], ${column})`;
        type = sql`int`;
        value = z.int32();
        break;
      case 'FILES':
        throw new BadRequestException(`${field.name}: Files cannot be sorted`);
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
