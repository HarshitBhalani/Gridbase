import type { CellValue, Field } from './index.js';

/** The text of a cell, as shown in the grid and copied to the clipboard. */
export function formatCell(field: Field, value: CellValue): string {
  if (field.type === 'CHECKBOX') return value === true ? 'TRUE' : 'FALSE';
  if (value === null) return '';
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
export function parseCell(field: Field, text: string): CellValue | undefined {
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
  }
}

function isDate(text: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || text.startsWith('0000')) return false;
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(text);
}

/** Tab-separated text, the format spreadsheets exchange through the clipboard. */
export function toTsv(rows: string[][]): string {
  const quote = (cell: string) =>
    /["\t\n\r]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell;
  return rows.map((row) => row.map(quote).join('\t')).join('\n');
}

export function parseTsv(text: string): string[][] {
  const rows: string[][] = [[]];
  let position = 0;
  while (position <= text.length) {
    let cell = '';
    if (text[position] === '"') {
      const quoted = /"((?:[^"]|"")*)"(?=[\t\r\n]|$)/y;
      quoted.lastIndex = position;
      const match = quoted.exec(text);
      if (match) {
        cell = match[1]!.replaceAll('""', '"');
        position = quoted.lastIndex;
      }
    }
    const plain = /[^\t\r\n]*/y;
    plain.lastIndex = position;
    cell += plain.exec(text)![0];
    position = plain.lastIndex;
    rows.at(-1)!.push(cell);

    if (position >= text.length) break;
    if (text[position] === '\t') {
      position++;
      continue;
    }
    position += text.startsWith('\r\n', position) ? 2 : 1;
    // Spreadsheets end the last row with a line break too.
    if (position >= text.length) break;
    rows.push([]);
  }
  return rows;
}
