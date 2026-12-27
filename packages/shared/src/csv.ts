import { listNames, parseCell } from './cell-text.js';
import { NAME_MAX_LENGTH } from './common.js';
import { parseDelimited, toDelimited } from './delimited.js';
import {
  blankField,
  MAX_TEXT_LENGTH,
  type CellValue,
  type Field,
  type FieldType,
} from './fields.js';

export interface CsvFile {
  /** Column names from the first row: never empty, and all different. */
  columns: string[];
  rows: string[][];
}

/** Reads comma, semicolon or tab-separated text whose first row holds the column names. */
export function parseCsv(text: string): CsvFile {
  const [header = [], ...rows] = parseDelimited(text, findDelimiter(text)).filter((row) =>
    row.some((cell) => cell.trim() !== ''),
  );
  const width = rows.reduce((max, row) => Math.max(max, row.length), header.length);
  const columns: string[] = [];
  for (let index = 0; index < width; index++) {
    const name = (header[index] ?? '')
      .replaceAll(/\p{Cc}+/gu, ' ')
      .trim()
      .slice(0, NAME_MAX_LENGTH)
      .trim();
    columns.push(uniqueName(name || `Column ${index + 1}`, columns));
  }
  return { columns, rows };
}

/** Adds a number to the name if it is taken. Case is ignored, as it is for field names. */
export function uniqueName(name: string, taken: string[]): string {
  const used = new Set(taken.map((other) => other.toLowerCase()));
  let result = name;
  for (let count = 2; used.has(result.toLowerCase()); count++) {
    const suffix = ` ${count}`;
    result = name.slice(0, NAME_MAX_LENGTH - suffix.length) + suffix;
  }
  return result;
}

/** The one that occurs most in the first line, outside quotes. A tab is hardly ever text. */
function findDelimiter(text: string): string {
  const [firstLine = ''] = text
    .slice(0, 100_000)
    .replaceAll(/"[^"]*"/g, '')
    .split(/[\r\n]/, 1);
  const count = (delimiter: string) => firstLine.split(delimiter).length;
  return ['\t', ',', ';'].reduce((best, other) => (count(other) > count(best) ? other : best));
}

/**
 * Spreadsheet programs run text such as "=HYPERLINK(...)" as a formula, and records can come from
 * strangers through the API. An apostrophe in front makes them show it as text. Numbers and phone
 * numbers such as "+91 98765 43210" are harmless and stay as they are.
 */
const FORMULA = /^(?:[=@\t\r]|[+-](?![\d\s().,%-]*$))/;

/** CSV with a byte order mark, without which Excel does not recognise UTF-8. */
export const CSV_START = '\uFEFF';
export const toCsvLines = (rows: string[][]) =>
  `${toDelimited(
    rows.map((row) => row.map((cell) => (FORMULA.test(cell) ? `'${cell}` : cell))),
    ',',
    '\r\n',
  )}\r\n`;

const withoutGuard = (text: string) =>
  text.startsWith("'") && FORMULA.test(text.slice(1)) ? text.slice(1) : text;

const SLASH_DATE = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/;

/**
 * Turns a CSV cell into a value for the field. Undefined when it does not fit.
 * `dayFirst` says how to read dates such as 05/06/2026.
 */
export function parseCsvCell(field: Field, cell: string, dayFirst: boolean): CellValue | undefined {
  const text = withoutGuard(cell);
  if (field.type === 'TEXT') {
    const clean = text.replaceAll('\0', '');
    return clean.length > MAX_TEXT_LENGTH ? undefined : clean || null;
  }
  if (field.type === 'DATE') {
    const match = SLASH_DATE.exec(text.trim());
    if (match) {
      const [, first, second, year] = match;
      const [day, month] = dayFirst ? [first, second] : [second, first];
      return parseCell(field, `${year}-${month!.padStart(2, '0')}-${day!.padStart(2, '0')}`);
    }
  }
  return parseCell(field, text);
}

const MAX_GUESSED_CHOICES = 10;
const MAX_CHOICE_LENGTH = 40;

export interface ColumnGuess {
  type: FieldType;
  /** Only matters for dates like 05/06/2026. Null when there are none. */
  dayFirst: boolean | null;
}

/** Finds the field type that fits every value of a column. */
export function guessColumn(cells: string[], preferDayFirst: boolean): ColumnGuess {
  const values = cells.map((cell) => withoutGuard(cell).trim()).filter(Boolean);
  const guess = (type: FieldType, dayFirst: boolean | null = null) => ({ type, dayFirst });
  if (values.length === 0) return guess('TEXT');
  if (values.every((value) => /^(true|false|yes|no)$/i.test(value))) return guess('CHECKBOX');

  const fits = (type: FieldType, dayFirst = true) => {
    const field = blankField(type);
    return values.every((value) => parseCsvCell(field, value, dayFirst) !== undefined);
  };
  // Phone numbers, codes such as 007, and numbers with more digits than a NUMBER can keep.
  const isCode = (value: string) => /^[+-]?0\d/.test(value) || value.replace(/\D/g, '').length > 15;
  if (!values.some((value) => isCode(value) || value.startsWith('+')) && fits('NUMBER')) {
    return guess('NUMBER');
  }
  const hasSlashDates = values.some((value) => SLASH_DATE.test(value));
  for (const dayFirst of [preferDayFirst, !preferDayFirst]) {
    if (fits('DATE', dayFirst)) return guess('DATE', hasSlashDates ? dayFirst : null);
  }
  if (fits('DATETIME')) return guess('DATETIME');
  const different = new Set(values.map((value) => value.toLowerCase()));
  const repeats = different.size <= MAX_GUESSED_CHOICES && values.length >= different.size * 3;
  if (repeats && values.every((value) => value.length <= MAX_CHOICE_LENGTH)) return guess('SELECT');
  return guess('TEXT');
}

const isChoiceName = (name: string) => name.length <= NAME_MAX_LENGTH && !/\p{Cc}/u.test(name);

/** Choice names in a column that the field does not have yet. `several`: more than one per cell. */
export function missingChoices(
  cells: string[],
  existing: { name: string }[],
  several = false,
): string[] {
  const known = new Set(existing.map(({ name }) => name.toLowerCase()));
  const missing: string[] = [];
  for (const cell of cells) {
    const whole = withoutGuard(cell).trim();
    const names = several && !known.has(whole.toLowerCase()) ? listNames(whole) : [whole];
    for (const name of names) {
      if (!name || known.has(name.toLowerCase()) || !isChoiceName(name)) continue;
      known.add(name.toLowerCase());
      missing.push(name);
    }
  }
  return missing;
}
