import {
  blankField,
  fieldOptionsInput,
  hasChoices,
  listNames,
  NAME_MAX_LENGTH,
  optionsProblem,
  parseCell,
  type BasePlan,
  type CellValue,
  type FieldOptionsInput,
  type PlannedField,
  type TablePlan,
} from '@gridbase/shared';
import { z } from 'zod';
import type { Question } from './claude.js';

const MAX_TABLES = 5;
const MAX_FIELDS = 15;
const MAX_ROWS = 5;

const SYSTEM = `You design tables for Gridbase, an app in which people keep records in tables. Someone describes what they want to keep track of, and you answer with the tables for it.

- Make one table for each kind of thing, and only those that are needed. Most descriptions need one to three tables, and ${MAX_TABLES} is the most.
- Every table has a text field "Name" as its first one, which says what a record is. Do not list it. Add three to eight more fields.
- Fields have one of these types:
  - TEXT. Its format can be email, url or phone.
  - NUMBER. Its format can be currency, percent or rating, which is one to five stars. For currency, also give the code of the currency, such as EUR.
  - DATE, or DATETIME where the time of day matters.
  - CHECKBOX.
  - SELECT for one of a few fixed choices, or MULTISELECT for several of them. Both need two to eight choices.
  - LINK for records of another table that belong to this one, such as the client of a project. In linksTo, give the name of the other table. Add the field to one of the two tables only, because the other one gets its side of the link by itself.
- What does not apply to a field stays empty: no choices, and null for its format, currency and linksTo.
- Give each table three made-up but realistic sample records. A record is a list of texts: the name first, then one for each field in the same order. Write numbers like 1250.5, percentages like 25%, ratings like 4, dates like 2026-12-31, times like 2026-12-31T09:30:00Z, and checkboxes as true or false. Write choices and linked records by their name, with commas between several of them. Leave the text empty for an empty cell.
- Keep all names short, and write them in the language of the description.
- If the text does not describe anything to keep track of, answer without tables.`;

/** The model has to say that there is none. If it could leave these out, it would forget some. */
const orNull = <T extends z.ZodType>(type: T) => type.nullable().default(null);

const answer = z.object({
  /** Of the base that holds the tables. */
  name: z.string(),
  tables: z.array(
    z.object({
      name: z.string(),
      fields: z.array(
        z.object({
          name: z.string(),
          type: z.enum([
            'TEXT',
            'NUMBER',
            'DATE',
            'DATETIME',
            'CHECKBOX',
            'SELECT',
            'MULTISELECT',
            'LINK',
          ]),
          choices: z.array(z.string()),
          format: orNull(z.enum(['email', 'url', 'phone', 'currency', 'percent', 'rating'])),
          currency: orNull(z.string()),
          linksTo: orNull(z.string()),
        }),
      ),
      records: z.array(z.array(z.string())),
    }),
  ),
});
type Answer = z.infer<typeof answer>;
type AnswerTable = Answer['tables'][number];
type AnswerField = AnswerTable['fields'][number];

export const planQuestion = (description: string, today: string): Question<Answer> => ({
  system: SYSTEM,
  content: `Today is ${today}. This is what I want to keep track of:\n\n${description}`,
  answer,
  effort: 'medium',
});

/** Leaves out whatever could not be created. */
export function toPlan({ name, tables }: Answer): BasePlan {
  const kept = tables.slice(0, MAX_TABLES).map((table, index) => ({
    name: toName(table.name) || `Table ${index + 1}`,
    fields: table.fields,
    records: table.records.slice(0, MAX_ROWS),
  }));
  return {
    name: toName(name) || 'Untitled base',
    tables: kept.map((table) =>
      toTable(
        table,
        kept.filter((other) => other !== table),
      ),
    ),
  };
}

interface Column {
  field: PlannedField;
  /** What its cells can name: choices, or records of the other table. */
  names: string[];
}

function toTable({ name, fields, records }: AnswerTable, others: AnswerTable[]): TablePlan {
  const names = new Set(['name']);
  const columns = fields
    .flatMap((field, index) => {
      const name = toName(field.name);
      if (!isNew(names, name)) return [];
      return [{ ...toColumn({ ...field, name }, others), position: index + 1 }];
    })
    .slice(0, MAX_FIELDS);
  return {
    name,
    fields: columns.map(({ field }) => field),
    rows: records.map((cells) => [
      nameOf(cells),
      ...columns.map((column) => toValue(column, cells[column.position]?.trim() ?? '')),
    ]),
  };
}

/** A list without choices could not be used, nor a link to nowhere. Both become texts. */
function toColumn(answered: AnswerField, others: AnswerTable[]): Column {
  const { name, type, linksTo } = answered;
  if (hasChoices(type)) {
    const choices = unique(answered.choices.map(toName));
    if (choices.length > 0) return { field: { name, type, choices }, names: choices };
  } else if (type === 'LINK') {
    const target = others.find((table) => isSame(table.name, toName(linksTo ?? '')));
    if (target) {
      const field = { name, type, choices: [], linksTo: target.name };
      return { field, names: target.records.flatMap((cells) => nameOf(cells) ?? []) };
    }
  } else {
    return { field: { name, type, choices: [], options: toOptions(answered) }, names: [] };
  }
  return { field: { name, type: 'TEXT', choices: [] }, names: [] };
}

function toOptions({ type, format, currency }: AnswerField): FieldOptionsInput | undefined {
  if (!format) return undefined;
  const code = format === 'currency' ? currency?.trim().toUpperCase() : undefined;
  const { data } = fieldOptionsInput.safeParse({ format, currency: code });
  return data && !optionsProblem(type, data) ? data : undefined;
}

function toValue({ field: { type, options = {} }, names }: Column, text: string): CellValue {
  const named = (name: string) => names.find((other) => isSame(other, name));
  if (type === 'SELECT') return named(text) ?? null;
  if (type === 'MULTISELECT' || type === 'LINK') {
    // A name can have a comma in it.
    const whole = named(text);
    const found = whole ? [whole] : unique(listNames(text).flatMap((name) => named(name) ?? []));
    return found.length > 0 ? found : null;
  }
  return parseCell({ ...blankField(type), options }, text) ?? null;
}

const nameOf = (cells: string[]) => cells[0]?.trim() || null;

const toName = (text: string) =>
  text
    .replaceAll(/\p{Cc}+/gu, ' ')
    .trim()
    .slice(0, NAME_MAX_LENGTH)
    .trim();

function unique(names: string[]): string[] {
  const known = new Set<string>();
  return names.filter((name) => isNew(known, name));
}

/** Upper and lower case make no difference. */
const isSame = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

function isNew(known: Set<string>, name: string): boolean {
  const key = name.toLowerCase();
  if (!key || known.has(key)) return false;
  known.add(key);
  return true;
}
