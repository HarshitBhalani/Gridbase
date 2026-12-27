import {
  DEFAULT_RATING,
  idParam,
  LINKS_PER_CELL,
  MAX_FILES_PER_CELL,
  MAX_TEXT_LENGTH,
  personId,
  type Attachment,
  type CellValue,
  type Field,
  type FieldType,
  type Reference,
} from '@gridbase/shared';
import { BadRequestException } from '@nestjs/common';
import { sql, type RawBuilder } from 'kysely';
import { z } from 'zod';

/** The Postgres column behind each field type. LINK and the computed types have none. */
export const columnTypes: Partial<Record<FieldType, RawBuilder<unknown>>> = {
  TEXT: sql`text`,
  NUMBER: sql`double precision`,
  DATE: sql`date`,
  DATETIME: sql`timestamptz`,
  CHECKBOX: sql`boolean not null default false`,
  SELECT: sql`text`,
  MULTISELECT: sql`text[]`,
  USER: sql`text`,
  FILES: sql`jsonb`,
};

const emptyToNull = (value: string | null) => value || null;
const listToNull = <T>(list: T[] | null) => (list?.length ? list : null);
const isUnique = (list: { id: string }[]) => new Set(list.map(({ id }) => id)).size === list.length;

// Postgres has no year 0, and texts with longer years are not sorted like the others.
const DATE = 'Use a date like 2026-12-31';
const isDate = (date: string) => /^\d{4}-/.test(date) && !date.startsWith('0000');
export const dateValue = z.iso.date(DATE).refine(isDate, DATE);
const TIME = 'Use a date with time like 2026-12-31T09:30:00Z';
/** Kept in UTC, whatever time zone it is given in. */
export const timeValue = z.iso
  .datetime({ offset: true, error: TIME })
  .transform((time) => new Date(time))
  .refine((time) => !Number.isNaN(time.getTime()) && isDate(time.toISOString()), TIME)
  .transform((time) => time.toISOString());

/** Checks a value for a cell. Empty ones come out as null, and as false for a checkbox. */
export function valueSchema(field: Field): z.ZodType<CellValue> {
  switch (field.type) {
    case 'TEXT':
      return z
        .string()
        .max(MAX_TEXT_LENGTH)
        .refine((text) => !text.includes('\0'), 'Contains a character that cannot be stored')
        .nullable()
        .transform(emptyToNull);
    case 'NUMBER': {
      const { format, max = DEFAULT_RATING } = field.options;
      if (format !== 'rating') return z.number().nullable();
      const problem = `Use a whole number from 1 to ${max}`;
      return z
        .int(problem)
        .min(0, problem)
        .max(max, problem)
        .nullable()
        .transform((stars) => stars || null);
    }
    case 'DATE':
      return dateValue.nullable();
    case 'DATETIME':
      return timeValue.nullable();
    case 'CHECKBOX':
      return z
        .boolean()
        .nullable()
        .transform((checked) => checked ?? false);
    case 'SELECT':
      return choiceOf(field).nullable();
    case 'MULTISELECT':
      return z
        .array(choiceOf(field), 'Use a list of choices')
        .refine((ids) => new Set(ids).size === ids.length, 'Use each choice once')
        .nullable()
        .transform(listToNull);
    case 'USER':
      // The name is filled in later, like everything else about records, people and files.
      return z
        .object({ id: personId }, 'Use a person like { "id": "..." }')
        .nullable() as z.ZodType<Reference | null>;
    case 'LINK': {
      const max = field.options.single ? 1 : LINKS_PER_CELL;
      return z
        .array(z.object({ id: idParam }), 'Use a list of records like [{ "id": "rec_..." }]')
        .max(max, max === 1 ? 'Link one record only' : `Link up to ${max} records`)
        .refine(isUnique, 'Link each record once')
        .nullable()
        .transform((records) => listToNull(records as Reference[] | null));
    }
    case 'FILES':
      return z
        .array(z.object({ id: idParam }), 'Use a list of files like [{ "id": "file_..." }]')
        .max(MAX_FILES_PER_CELL, `Use up to ${MAX_FILES_PER_CELL} files`)
        .refine(isUnique, 'Add each file once')
        .nullable()
        .transform((files) => listToNull(files as Attachment[] | null));
    default:
      return z.never('Gridbase works this out, so it cannot be changed');
  }
}

export const choiceOf = ({ choices }: Pick<Field, 'choices'>) =>
  z.string().refine((id) => choices.some((choice) => choice.id === id), 'Unknown choice');

export type ValueParser = (values: Record<string, unknown>) => Record<string, CellValue>;

/** Checks cell values against the fields of a table. */
export function createValueParser(fields: Field[]): ValueParser {
  const schemas = new Map(
    fields.map((field) => [field.id, { name: field.name, schema: valueSchema(field) }]),
  );
  return (values) => {
    const parsed: Record<string, CellValue> = {};
    for (const [fieldId, value] of Object.entries(values)) {
      const field = schemas.get(fieldId);
      if (!field) throw new BadRequestException(`Unknown field: ${fieldId.slice(0, 40)}`);
      const result = field.schema.safeParse(value);
      if (!result.success) {
        throw new BadRequestException(`${field.name}: ${result.error.issues[0]!.message}`);
      }
      parsed[fieldId] = result.data;
    }
    return parsed;
  };
}
