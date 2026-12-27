import { NAME_MAX_LENGTH, parseCell, type BasePlan, type TablePlan } from '@gridbase/shared';
import { z } from 'zod';
import type { Question } from './claude.js';

const MAX_TABLES = 5;
const MAX_FIELDS = 15;
const MAX_ROWS = 5;

const SYSTEM = `You design tables for Gridbase, an app in which people keep records in tables. Someone describes what they want to keep track of, and you answer with the tables for it.

- Make one table for each kind of thing, and only those that are needed. Most descriptions need one to three tables, and ${MAX_TABLES} is the most.
- Every table has a text field "Name" as its first one, which says what a record is. Do not list it. Add three to eight more fields.
- Tables cannot be linked to each other. Where a record belongs to one in another table, add a TEXT field that holds its name.
- Field types are TEXT, NUMBER, DATE, CHECKBOX and SELECT. SELECT is for one of a few fixed choices, and needs two to eight of them. The other types have no choices.
- Give each table three made-up but realistic sample records. A record is a list of texts: the name first, then one for each field in the same order. Write numbers like 1250.5, dates like 2026-12-31, checkboxes as true or false, choices by their name, and leave the text empty for an empty cell.
- Keep all names short, and write them in the language of the description.
- If the text does not describe anything to keep track of, answer without tables.`;

const answer = z.object({
  /** Of the base that holds the tables. */
  name: z.string(),
  tables: z.array(
    z.object({
      name: z.string(),
      fields: z.array(
        z.object({
          name: z.string(),
          type: z.enum(['TEXT', 'NUMBER', 'DATE', 'CHECKBOX', 'SELECT']),
          choices: z.array(z.string()),
        }),
      ),
      records: z.array(z.array(z.string())),
    }),
  ),
});
type Answer = z.infer<typeof answer>;

export const planQuestion = (description: string, today: string): Question<Answer> => ({
  system: SYSTEM,
  content: `Today is ${today}. This is what I want to keep track of:\n\n${description}`,
  answer,
  effort: 'medium',
});

/** Leaves out whatever could not be created. */
export const toPlan = ({ name, tables }: Answer): BasePlan => ({
  name: toName(name) || 'Untitled base',
  tables: tables.slice(0, MAX_TABLES).map(toTable),
});

function toTable({ name, fields, records }: Answer['tables'][number], index: number): TablePlan {
  const names = new Set(['name']);
  const columns = fields.flatMap(({ name, type, choices }, position) => {
    const field = { name: toName(name), type, choices: unique(choices.map(toName)) };
    if (!isNew(names, field.name)) return [];
    // A list without choices could not be used.
    if (type !== 'SELECT' || field.choices.length === 0) field.choices = [];
    if (type === 'SELECT' && field.choices.length === 0) field.type = 'TEXT';
    return [{ ...field, position: position + 1 }];
  });
  const kept = columns.slice(0, MAX_FIELDS);
  return {
    name: toName(name) || `Table ${index + 1}`,
    fields: kept.map(({ name, type, choices }) => ({ name, type, choices })),
    rows: records
      .slice(0, MAX_ROWS)
      .map((cells) => [
        cells[0]?.trim() || null,
        ...kept.map(({ position, ...field }) => toValue(field, cells[position] ?? '')),
      ]),
  };
}

function toValue({ choices, ...field }: Required<TablePlan['fields'][number]>, text: string) {
  const named = choices.map((name) => ({ id: name, name }));
  return parseCell({ ...field, id: '', width: 0, choices: named }, text.trim()) ?? null;
}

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
function isNew(known: Set<string>, name: string): boolean {
  const key = name.toLowerCase();
  if (!key || known.has(key)) return false;
  known.add(key);
  return true;
}
