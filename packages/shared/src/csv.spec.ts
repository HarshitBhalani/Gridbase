import { describe, expect, it } from 'vitest';
import {
  guessColumn,
  missingChoices,
  parseCsv,
  parseCsvCell,
  toCsvLines,
  uniqueName,
} from './csv.js';
import { formatCell } from './cell-text.js';
import { blankField, type CellValue, type Field, type FieldType } from './fields.js';

const read = (type: FieldType, text: string, dayFirst = true) =>
  parseCsvCell(blankField(type), text, dayFirst);

describe('parseCsv', () => {
  it('reads the usual delimiters', () => {
    const expected = { columns: ['Name', 'Price, net'], rows: [['A;B\tC', '5']] };
    expect(parseCsv('Name,"Price, net"\r\nA;B\tC,5\r\n')).toEqual(expected);
    expect(parseCsv('Name;"Price, net"\n"A;B\tC";5')).toEqual(expected);
    expect(parseCsv('Name\tPrice, net\n"A;B\tC"\t5')).toEqual(expected);
  });

  it('makes usable column names and skips empty rows', () => {
    const file = parseCsv(` Name ,name,,"Two\nlines"\n,,,\n1,2,3,4,5\n\n`);
    expect(file.columns).toEqual(['Name', 'name 2', 'Column 3', 'Two lines', 'Column 5']);
    expect(file.rows).toEqual([['1', '2', '3', '4', '5']]);
    expect(parseCsv('')).toEqual({ columns: [], rows: [] });
  });

  it('keeps unique names within the length limit', () => {
    const long = 'x'.repeat(100);
    expect(uniqueName(long, [long])).toBe(`${'x'.repeat(98)} 2`);
  });
});

it('writes the same line break everywhere', () => {
  expect(
    toCsvLines([
      ['a', 'b,c'],
      ['d', ''],
    ]),
  ).toBe('a,"b,c"\r\nd,\r\n');
});

describe('formulas', () => {
  it.each(['=1+1', '@SUM(A1)', '+cmd|calc', '-2+3+cmd', '\t=1'])('are disarmed: %j', (text) => {
    const line = toCsvLines([[text]]);
    expect(line.replace(/^"/, '').startsWith("'")).toBe(true);
    expect(read('TEXT', `'${text}`)).toBe(text);
  });

  it.each(['-5.5', '+91 98765 43210', "'quoted'", "it's", 'a=b'])('are not seen in %j', (text) => {
    expect(toCsvLines([[text]])).toBe(`${text}\r\n`);
    expect(read('TEXT', text)).toBe(text);
  });
});

it('brings back every kind of cell that it wrote', () => {
  const choices = [
    { id: 'opt_1', name: '@home' },
    { id: 'opt_2', name: '=x, y' },
  ];
  const fields: [Partial<Field>, CellValue][] = [
    [{ type: 'NUMBER' }, -1e-7],
    [{ type: 'NUMBER', options: { format: 'percent' } }, -0.05],
    [{ type: 'NUMBER', options: { format: 'duration' } }, -5400],
    [{ type: 'SELECT', choices }, 'opt_1'],
    [{ type: 'MULTISELECT', choices }, ['opt_1', 'opt_2']],
    [{ type: 'MULTISELECT', choices }, ['opt_2']],
  ];
  for (const [given, value] of fields) {
    const field = { ...blankField(given.type!), ...given };
    const [[cell] = []] = parseCsv(toCsvLines([['Name'], [formatCell(field, value)]])).rows;
    expect(parseCsvCell(field, cell!, true)).toEqual(value);
    expect(missingChoices([cell!], choices, true)).toEqual(
      given.type === 'NUMBER' ? [expect.any(String)] : [],
    );
  }
});

describe('parseCsvCell', () => {
  it('reads dates in the given order', () => {
    expect(read('DATE', '31/12/2026')).toBe('2026-12-31');
    expect(read('DATE', '5-6-2026')).toBe('2026-06-05');
    expect(read('DATE', '5.6.2026', false)).toBe('2026-05-06');
    expect(read('DATE', '2026-12-31', false)).toBe('2026-12-31');
    expect(read('DATE', '31/12/2026', false)).toBeUndefined();
    expect(read('DATE', '30/02/2026')).toBeUndefined();
    expect(read('DATE', '01/02/26')).toBeUndefined();
  });

  it('refuses text that is too long', () => {
    expect(read('TEXT', 'x'.repeat(100_001))).toBeUndefined();
    expect(read('TEXT', 'a\0b')).toBe('ab');
  });
});

describe('guessColumn', () => {
  it.each<[string[], FieldType]>([
    [['1', '2,500.5', '', '-3'], 'NUMBER'],
    [['007', '12'], 'TEXT'],
    [['+919876543210'], 'TEXT'],
    [['12345678901234567'], 'TEXT'],
    [['Yes', 'no', ''], 'CHECKBOX'],
    [['1', '0', '1'], 'NUMBER'],
    [['2026-12-31', ''], 'DATE'],
    [['2026-12-31 09:30', '2027-01-02T10:00:00Z'], 'DATETIME'],
    [['Open', 'open', 'Closed', 'Open', 'Closed', 'Open'], 'SELECT'],
    [['Asha', 'Ravi', 'Meera'], 'TEXT'],
    [['', ' '], 'TEXT'],
  ])('%j is %s', (cells, type) => {
    expect(guessColumn(cells, true)).toEqual({ type, dayFirst: null });
  });

  it('finds the order of day and month where it is clear', () => {
    expect(guessColumn(['05/06/2026', '31/12/2026'], false)).toEqual({
      type: 'DATE',
      dayFirst: true,
    });
    expect(guessColumn(['05/06/2026'], true).dayFirst).toBe(true);
    expect(guessColumn(['05/06/2026'], false).dayFirst).toBe(false);
    expect(guessColumn(['31/12/2026', '12/31/2026'], true).type).toBe('TEXT');
  });
});

it('finds the choices that are missing', () => {
  expect(missingChoices(['Open', ' closed ', 'Closed', '', 'New'], [{ name: 'open' }])).toEqual([
    'closed',
    'New',
  ]);
  expect(
    missingChoices(['Red, "Blue, dark"', 'red', 'Big, small'], [{ name: 'Big, small' }], true),
  ).toEqual(['Red', 'Blue, dark']);
});
