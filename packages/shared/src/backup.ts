import { z } from 'zod';
import { idParam, nameText, personId } from './common.js';
import {
  FIELD_TYPES,
  fieldOptionsInput,
  hasChoices,
  LINKS_PER_CELL,
  MAX_CHOICES,
  MAX_FIELD_WIDTH,
  MAX_FIELDS,
  MAX_FILES_PER_CELL,
  MAX_TABLES,
  MAX_TEXT_LENGTH,
  MIN_FIELD_WIDTH,
  optionsProblem,
  type Attachment,
  type Reference,
} from './fields.js';
import {
  automationSettingsInput,
  createPageInput,
  createViewInput,
  formContentInput,
  MAX_AUTOMATIONS,
  MAX_FORMS,
  MAX_INTERFACES,
  MAX_PAGES,
  MAX_VIEWS,
} from './index.js';

/** Every backup starts with these two. A change that older versions cannot read needs a new one. */
export const BACKUP_FORMAT = 'gridbase-backup';
export const BACKUP_VERSION = 1;

/** A browser has to hold all of it at once. */
export const MAX_BACKUP_MB = 200;
/** In all tables together. */
export const MAX_BACKUP_RECORDS = 500_000;

const field = z
  .strictObject({
    id: idParam,
    name: nameText,
    type: z.enum(FIELD_TYPES),
    width: z.number().int().min(MIN_FIELD_WIDTH).max(MAX_FIELD_WIDTH),
    choices: z.array(z.strictObject({ id: idParam, name: nameText })).max(MAX_CHOICES),
    options: fieldOptionsInput.extend({
      inverseId: idParam.optional(),
      // With the names of fields. It can be longer than what was typed, if those were IDs.
      formula: z.string().min(1).max(MAX_TEXT_LENGTH).optional(),
    }),
  })
  .superRefine(({ type, choices, options: { inverseId, ...options } }, context) => {
    const names = new Set(choices.map(({ name }) => name.toLowerCase()));
    const problem =
      (choices.length > 0 && !hasChoices(type) && `A ${type} field has no choices`) ||
      (names.size < choices.length && 'Choices need different names') ||
      ((type === 'LINK') !== (inverseId !== undefined) && 'A link needs a field on both sides') ||
      optionsProblem(type, options);
    if (problem) context.addIssue({ code: 'custom', message: problem });
  });
export type BackupField = z.infer<typeof field>;

const inTable = { name: nameText, tableId: idParam };
const backupFile = z.strictObject({
  format: z.literal(BACKUP_FORMAT),
  version: z.literal(BACKUP_VERSION),
  /** The base that it was made of. */
  name: nameText,
  createdAt: z.iso.datetime(),
  forms: z.array(z.strictObject({ ...inTable, content: formContentInput })).max(MAX_FORMS),
  interfaces: z
    .array(
      z.strictObject({
        name: nameText,
        pages: z
          .array(
            createPageInput.required().extend({
              /** Whether others could see it as it is here. */
              published: z.boolean(),
            }),
          )
          .max(MAX_PAGES),
      }),
    )
    .max(MAX_INTERFACES),
  automations: z
    .array(z.strictObject({ ...inTable, settings: automationSettingsInput }))
    .max(MAX_AUTOMATIONS),
  tables: z
    .array(
      z.strictObject({
        id: idParam,
        name: nameText,
        fields: z.array(field).max(MAX_FIELDS),
        views: z.array(createViewInput.required()).max(MAX_VIEWS),
        /** What they have to look like depends on the fields, see `recordsOf`. */
        records: z.array(z.unknown()),
      }),
    )
    .max(MAX_TABLES),
});
type BackupFile = z.infer<typeof backupFile>;

/**
 * A cell as in the API, but links are only IDs. Cells that are empty or worked out by the server are
 * left out. Of files, only this is kept and not what is in them.
 */
export type BackupCell = string | number | boolean | string[] | Reference | Attachment[];
export interface BackupRecord {
  id: string;
  /** By field ID. */
  values: Record<string, BackupCell>;
}
export type BackupTable = Omit<BackupFile['tables'][number], 'records'> & {
  records: BackupRecord[];
};
/** A whole base in one file, to keep it somewhere else or to make a new one of it. */
export type Backup = Omit<BackupFile, 'tables'> & { tables: BackupTable[] };

function cellOf({ type, choices }: BackupField): z.ZodType<BackupCell> {
  const choice = z.enum(choices.map(({ id }) => id));
  switch (type) {
    case 'TEXT':
      return z.string().max(MAX_TEXT_LENGTH);
    case 'NUMBER':
      return z.number();
    case 'DATE':
      return z.iso.date();
    case 'DATETIME':
      return z.iso.datetime();
    case 'CHECKBOX':
      return z.boolean();
    case 'SELECT':
      return choice;
    case 'MULTISELECT':
      return z.array(choice);
    case 'USER':
      return z.strictObject({ id: personId, name: z.string() });
    case 'LINK':
      return z.array(idParam).max(LINKS_PER_CELL);
    case 'FILES':
      return z
        .array(
          z.strictObject({ id: idParam, name: z.string(), type: z.string(), size: z.number() }),
        )
        .max(MAX_FILES_PER_CELL);
    default:
      return z.never('This is worked out by itself');
  }
}

const recordsOf = (fields: BackupField[]) =>
  z.array(
    z.strictObject({
      id: idParam,
      values: z.strictObject(
        Object.fromEntries(fields.map((item) => [item.id, cellOf(item).optional()])),
      ),
    }),
  );

/** Checks everything about a file before anything is made of it, because it can be from anyone. */
export function readBackup(text: string): Backup {
  const data = parse(text);
  const start = z.object({ format: z.literal(BACKUP_FORMAT), version: z.number() });
  const { success, data: found } = start.safeParse(data);
  if (!success) throw new Error('This file is not a backup of a base.');
  if (found.version > BACKUP_VERSION) {
    throw new Error('This backup is from a newer version of Gridbase, which this one cannot read.');
  }
  const { tables, ...rest } = check(backupFile, data);
  const count = tables.reduce((sum, { records }) => sum + records.length, 0);
  if (count > MAX_BACKUP_RECORDS) {
    throw new Error(`A backup can have up to ${MAX_BACKUP_RECORDS.toLocaleString()} records.`);
  }
  const checked = tables.map((table, index) => ({
    ...table,
    records: check(recordsOf(table.fields), table.records, [
      'tables',
      index,
      'records',
    ]) as BackupRecord[],
  }));
  const ids = checked.flatMap(({ id, fields, records }) => [
    id,
    ...fields.flatMap((item) => [item.id, ...item.choices.map((choice) => choice.id)]),
    ...records.map((record) => record.id),
  ]);
  if (new Set(ids).size !== ids.length) throw damaged('The same ID is in it twice.');
  return { ...rest, tables: checked };
}

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function check<T>(schema: z.ZodType<T>, data: unknown, path: PropertyKey[] = []): T {
  const result = schema.safeParse(data);
  if (result.success) return result.data;
  const issue = result.error.issues[0]!;
  throw damaged(`${[...path, ...issue.path].join('.')}: ${issue.message}`);
}

const damaged = (reason: string) => new Error(`This backup is damaged. ${reason}`);
