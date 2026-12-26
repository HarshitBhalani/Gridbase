import type { Attachment, CellValue, Field } from './index.js';

/** The text of a cell, as shown in the grid and copied to the clipboard. */
export function formatCell(field: Field, value: CellValue): string {
  if (field.type === 'CHECKBOX') return value === true ? 'TRUE' : 'FALSE';
  if (value === null) return '';
  if (Array.isArray(value)) return value.map(({ name }) => name).join(', ');
  if (field.type === 'SELECT') {
    return field.choices.find((choice) => choice.id === value)?.name ?? '';
  }
  return String(value);
}

/** Digits with optional thousands separators, also in the Indian style: 1,00,000.50 */
const NUMBER = /^[+-]?(\d{1,3}(,\d{2,3})*,\d{3}|\d+)?(\.\d+)?(e[+-]?\d+)?$/i;
const CHECKED = ['true', 'yes', '1', 'checked'];
const UNCHECKED = ['', 'false', 'no', '0', 'unchecked'];

/** Turns typed or pasted text into a cell value. Undefined when it does not fit the field. */
export function parseCell(
  field: Field,
  text: string,
): Exclude<CellValue, Attachment[]> | undefined {
  if (field.type === 'TEXT') return text || null;
  const trimmed = text.trim();
  if (field.type === 'CHECKBOX') {
    const word = trimmed.toLowerCase();
    if (CHECKED.includes(word)) return true;
    return UNCHECKED.includes(word) ? false : undefined;
  }
  if (trimmed === '') return null;
  switch (field.type) {
    case 'NUMBER': {
      const number = Number(trimmed.replaceAll(',', ''));
      return NUMBER.test(trimmed) && Number.isFinite(number) ? number : undefined;
    }
    case 'DATE':
      return isDate(trimmed) ? trimmed : undefined;
    case 'SELECT': {
      const name = trimmed.toLowerCase();
      return field.choices.find((choice) => choice.name.toLowerCase() === name)?.id;
    }
    case 'FILES':
      // A name is not enough to find a file.
      return undefined;
  }
}

function isDate(text: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || text.startsWith('0000')) return false;
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(text);
}
