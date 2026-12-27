import { parseDelimited } from './delimited.js';
import {
  DEFAULT_RATING,
  isComputed,
  numberOptionsOf,
  valueTypeOf,
  type CellValue,
  type Field,
  type FieldOptions,
  type Reference,
} from './fields.js';

type CellField = Pick<Field, 'type' | 'choices' | 'options' | 'result'>;

/**
 * The text of a cell, as it is typed, copied to the clipboard and exported. `parseCell` reads it
 * back, except for records, people and files, whose names are not enough to find them again.
 */
export function formatCell(field: CellField, value: CellValue): string {
  return textOf(field, value, numberText, (time) => timeText(time, true));
}

/** The text of a cell as people see it, with the format of its numbers. */
export function showCell(field: CellField, value: CellValue): string {
  return textOf(field, value, showNumber, (time) => timeText(time));
}

function textOf(
  field: CellField,
  value: CellValue,
  numbers: (value: number, options: FieldOptions) => string,
  times: (value: string) => string,
): string {
  const type = valueTypeOf(field);
  if (type === 'CHECKBOX') return value === true ? 'TRUE' : 'FALSE';
  if (value === null) return '';
  const options = numberOptionsOf(field);
  switch (type) {
    case 'NUMBER':
      return typeof value === 'number' ? numbers(value, options) : '';
    case 'DATETIME':
      return times(String(value as string));
    case 'SELECT':
      return field.choices.find((choice) => choice.id === value)?.name ?? '';
    case 'MULTISELECT':
      return listText(
        (value as string[]).flatMap(
          (id) => field.choices.find((choice) => choice.id === id)?.name ?? [],
        ),
      );
    case 'REFERENCE':
    case 'FILES':
      return [value as Reference | Reference[]]
        .flat()
        .map(({ name }) => name)
        .join(', ');
    case 'LIST': {
      const { result } = field;
      return (value as (string | number | boolean)[])
        .map((item) =>
          typeof item === 'number'
            ? numbers(item, options)
            : typeof item === 'boolean'
              ? item
                ? 'TRUE'
                : 'FALSE'
              : result?.type === 'DATETIME'
                ? times(item)
                : item,
        )
        .join(', ');
    }
    default:
      return String(value as string);
  }
}

/** Without rounding, so that nothing is lost when it is copied. */
function numberText(value: number, { format }: FieldOptions): string {
  if (format === 'percent') return `${Number((value * 100).toPrecision(15))}%`;
  return format === 'duration' ? durationText(value) : String(value);
}

const formats = new Map<string, Intl.NumberFormat>();
/** Making one takes much longer than using it. */
function numberFormat(options: Intl.NumberFormatOptions) {
  const key = JSON.stringify(options);
  let format = formats.get(key);
  if (!format) formats.set(key, (format = new Intl.NumberFormat(undefined, options)));
  return format;
}

export function showNumber(value: number, { format, decimals, currency }: FieldOptions): string {
  const digits =
    decimals === undefined
      ? {}
      : { minimumFractionDigits: decimals, maximumFractionDigits: decimals };
  switch (format) {
    case 'currency':
      return numberFormat({ style: 'currency', currency: currency ?? 'USD', ...digits }).format(
        value,
      );
    case 'percent':
      return numberFormat({ style: 'percent', maximumFractionDigits: 2, ...digits }).format(value);
    case 'duration':
      return durationText(value);
    default:
      return decimals === undefined ? String(value) : numberFormat(digits).format(value);
  }
}

const two = (part: number) => String(part).padStart(2, '0');

/** Seconds as hours and minutes, such as 1:05, and 1:05:30 where they do not come out even. */
function durationText(value: number): string {
  const seconds = Math.round(Math.abs(value));
  const rest = seconds % 60 ? `:${two(seconds % 60)}` : '';
  const hours = Math.floor(seconds / 3600);
  return `${value < 0 ? '-' : ''}${hours}:${two(Math.floor(seconds / 60) % 60)}${rest}`;
}

/** A moment such as 2026-12-31 09:30, in the time zone of whoever looks at it. */
export function timeText(value: string, exact = false): string {
  const time = new Date(value);
  const date = [time.getMonth() + 1, time.getDate()].map(two).join('-');
  const seconds = exact && time.getSeconds() ? `:${two(time.getSeconds())}` : '';
  return `${String(time.getFullYear()).padStart(4, '0')}-${date} ${two(time.getHours())}:${two(time.getMinutes())}${seconds}`;
}

const listText = (names: string[]) =>
  names.map((name) => (/[",]/.test(name) ? `"${name.replaceAll('"', '""')}"` : name)).join(', ');

/** The names in a cell that can hold several, separated by commas or line breaks. */
export const listNames = (text: string) =>
  parseDelimited(text.trim().replaceAll(/,\s+"/g, ',"'), ',')
    .flat()
    .map((name) => name.trim())
    .filter(Boolean);

/** Digits with optional thousands separators, also in the Indian style: 1,00,000.50 */
const NUMBER = /^[+-]?(\d{1,3}(,\d{2,3})*,\d{3}|\d+)?(\.\d+)?(e[+-]?\d+)?$/i;
const DURATION = /^([+-]?)(\d+)(?::([0-5]?\d))?(?::([0-5]?\d))?$/;
const MONEY = /^([+-]?)\s*(?:\p{Sc}|[A-Z]{3}\s)\s*|\s*(?:\p{Sc}|\s[A-Z]{3})$/gu;
const CHECKED = ['true', 'yes', '1', 'checked'];
const UNCHECKED = ['', 'false', 'no', '0', 'unchecked'];

type ParsedValue = string | number | boolean | string[] | null;

/** Turns typed or pasted text into a cell value. Undefined when it does not fit the field. */
export function parseCell(field: CellField, text: string): ParsedValue | undefined {
  // A name is not enough to find a file, a record or a person.
  if (isComputed(field.type) || ['FILES', 'LINK', 'USER'].includes(field.type)) return undefined;
  return parseText(field, text);
}

/** Like `parseCell`, for a text that a field is compared with. That works for all types. */
export function parseText(field: CellField, text: string): ParsedValue | undefined {
  const type = valueTypeOf(field);
  if (type === 'TEXT' || type === 'REFERENCE' || type === 'LIST') return text || null;
  const trimmed = text.trim();
  if (type === 'CHECKBOX') {
    const word = trimmed.toLowerCase();
    if (CHECKED.includes(word)) return true;
    return UNCHECKED.includes(word) ? false : undefined;
  }
  if (trimmed === '') return null;
  switch (type) {
    case 'NUMBER':
      return parseNumber(trimmed, numberOptionsOf(field));
    case 'DATE':
      return isDate(trimmed) ? trimmed : undefined;
    case 'DATETIME':
      return parseTime(trimmed);
    case 'SELECT':
      return choiceNamed(field, trimmed);
    case 'MULTISELECT': {
      const only = choiceNamed(field, trimmed);
      if (only) return [only];
      const ids = listNames(trimmed).map((name) => choiceNamed(field, name));
      return ids.every((id) => id !== undefined) ? [...new Set(ids)] : undefined;
    }
    default:
      return undefined;
  }
}

function choiceNamed({ choices }: CellField, text: string) {
  const name = text.toLowerCase();
  return choices.find((choice) => choice.name.toLowerCase() === name)?.id;
}

function parseNumber(text: string, { format, max = DEFAULT_RATING }: FieldOptions) {
  if (format === 'duration') {
    const [, sign, first, second, third] = DURATION.exec(text) ?? [];
    if (first === undefined) return undefined;
    // A number alone is taken as minutes.
    const seconds =
      second === undefined
        ? Number(first) * 60
        : Number(first) * 3600 + Number(second) * 60 + Number(third ?? 0);
    return sign === '-' ? -seconds : seconds;
  }
  if (format === 'percent') text = text.replace(/\s*%$/, '');
  if (format === 'currency') text = text.replaceAll(MONEY, '$1');
  const number = Number(text.replaceAll(',', ''));
  if (!text || !NUMBER.test(text) || !Number.isFinite(number)) return undefined;
  if (format === 'percent') return Number((number / 100).toPrecision(15));
  if (format !== 'rating') return number;
  if (number === 0) return null;
  return Number.isInteger(number) && number > 0 && number <= max ? number : undefined;
}

function isDate(text: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || text.startsWith('0000')) return false;
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(text);
}

const MOMENT =
  /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{1,2}):([0-5]\d)(?::([0-5]\d)(?:\.\d+)?)?\s?(Z|[+-]\d{2}:?\d{2})?)?$/i;

/** Without a time zone, it is the one of whoever typed it. Without a time, the day begins. */
function parseTime(text: string): string | undefined {
  const [, date, hours = '0', minutes = '00', seconds = '00', zone = ''] = MOMENT.exec(text) ?? [];
  if (!date || !isDate(date) || Number(hours) > 23) return undefined;
  const offset = zone.length === 5 ? `${zone.slice(0, 3)}:${zone.slice(3)}` : zone.toUpperCase();
  const time = new Date(`${date}T${hours.padStart(2, '0')}:${minutes}:${seconds}${offset}`);
  return Number.isNaN(time.getTime()) ? undefined : time.toISOString();
}
