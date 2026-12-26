import {
  idParam,
  MAX_FILES_PER_CELL,
  MAX_TEXT_LENGTH,
  type Attachment,
  type CellValue,
  type Choice,
  type Field,
  type FieldType,
} from '@gridbase/shared';
import { BadRequestException } from '@nestjs/common';
import { sql } from 'kysely';
import { z } from 'zod';
import type { FieldModel } from '../generated/prisma/models.js';

/** The Postgres column behind each field type. */
export const columnTypes = {
  TEXT: sql`text`,
  NUMBER: sql`double precision`,
  DATE: sql`date`,
  CHECKBOX: sql`boolean not null default false`,
  SELECT: sql`text`,
  FILES: sql`jsonb`,
} satisfies Record<FieldType, unknown>;

export const fieldSelect = {
  id: true,
  name: true,
  type: true,
  width: true,
  choices: true,
} as const;

export function toField(row: Pick<FieldModel, keyof typeof fieldSelect>): Field {
  return { ...row, choices: row.choices as unknown as Choice[] };
}

const emptyToNull = (value: string | null) => value || null;

export function valueSchema(field: Field): z.ZodType<CellValue> {
  switch (field.type) {
    case 'TEXT':
      return z
        .string()
        .max(MAX_TEXT_LENGTH)
        .refine((text) => !text.includes('\0'), 'Contains a character that cannot be stored')
        .nullable()
        .transform(emptyToNull);
    case 'NUMBER':
      return z.number().nullable();
    case 'DATE':
      // Postgres has no year 0.
      return z.iso
        .date('Use a date like 2026-12-31')
        .refine((date) => !date.startsWith('0000'), 'Use a date like 2026-12-31')
        .nullable();
    case 'CHECKBOX':
      return z
        .boolean()
        .nullable()
        .transform((checked) => checked ?? false);
    case 'SELECT':
      return z
        .string()
        .refine((id) => field.choices.some((choice) => choice.id === id), 'Unknown choice')
        .nullable();
    case 'FILES':
      // Everything but the ID is filled in later, from what is known about the file.
      return z
        .array(z.object({ id: idParam }), 'Use a list of files like [{ "id": "file_..." }]')
        .max(MAX_FILES_PER_CELL, `Use up to ${MAX_FILES_PER_CELL} files`)
        .refine(
          (files) => new Set(files.map(({ id }) => id)).size === files.length,
          'Add each file once',
        )
        .nullable()
        .transform((files) => (files?.length ? (files as Attachment[]) : null));
  }
}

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
