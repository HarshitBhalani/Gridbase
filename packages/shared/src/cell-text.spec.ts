import { describe, expect, it } from 'vitest';
import { formatCell, parseCell, parseText, showCell } from './cell-text.js';
import {
  blankField,
  type CellValue,
  type Field,
  type FieldOptions,
  type FieldType,
} from './fields.js';

const field = (type: FieldType, options: FieldOptions = {}): Field => ({
  ...blankField(type, [
    { id: 'opt_1', name: 'In progress' },
    { id: 'opt_2', name: 'Red, dark' },
  ]),
  options,
});

describe('parseCell', () => {
  it.each<[FieldType, string, CellValue | undefined]>([
    ['TEXT', ' a ', ' a '],
    ['TEXT', '', null],
    ['NUMBER', '1250.5', 1250.5],
    ['NUMBER', '1,250.50', 1250.5],
    ['NUMBER', '1,00,000', 100000],
    ['NUMBER', '-.5', -0.5],
    ['NUMBER', '1e+21', 1e21],
    ['NUMBER', ' ', null],
    ['NUMBER', '1,5', undefined],
    ['NUMBER', '1.250,50', undefined],
    ['NUMBER', '₹500', undefined],
    ['NUMBER', '0x10', undefined],
    ['NUMBER', '1e999', undefined],
    ['NUMBER', '-', undefined],
    ['DATE', '2028-02-29', '2028-02-29'],
    ['DATE', '2026-02-29', undefined],
    ['DATE', '31/12/2026', undefined],
    ['CHECKBOX', 'TRUE', true],
    ['CHECKBOX', 'no', false],
    ['CHECKBOX', '', false],
    ['CHECKBOX', 'maybe', undefined],
    ['SELECT', 'in PROGRESS', 'opt_1'],
    ['SELECT', '', null],
    ['SELECT', 'Unknown', undefined],
    ['MULTISELECT', 'red, dark', ['opt_2']],
    ['MULTISELECT', 'In progress, "Red, dark", in progress', ['opt_1', 'opt_2']],
    ['MULTISELECT', ' ', null],
    ['MULTISELECT', 'In progress, Unknown', undefined],
    ['DATETIME', '2026-12-31T09:30:00Z', '2026-12-31T09:30:00.000Z'],
    ['DATETIME', '2026-12-31 09:30 +0530', '2026-12-31T04:00:00.000Z'],
    ['DATETIME', '2026-02-29 10:00', undefined],
    ['DATETIME', '2026-12-31 24:00', undefined],
    ['DATETIME', 'tomorrow', undefined],
    ['LINK', 'Acme', undefined],
    ['USER', 'Asha', undefined],
    ['CREATED_AT', '2026-12-31', undefined],
  ])('%s %j', (type, text, expected) => {
    expect(parseCell(field(type), text)).toEqual(expected);
  });

  it.each<[FieldOptions, string, number | null | undefined]>([
    [{ format: 'currency', currency: 'INR' }, '₹1,00,000.50', 100000.5],
    [{ format: 'currency', currency: 'INR' }, '-₹5', -5],
    [{ format: 'currency', currency: 'EUR' }, '12 EUR', 12],
    [{ format: 'currency', currency: 'EUR' }, '12 €', 12],
    [{ format: 'currency', currency: 'EUR' }, '€', undefined],
    [{ format: 'percent' }, '7%', 0.07],
    [{ format: 'percent' }, '12.5', 0.125],
    [{ format: 'duration' }, '1:30', 5400],
    [{ format: 'duration' }, '-1:30:15', -5415],
    [{ format: 'duration' }, '90', 5400],
    [{ format: 'duration' }, '1:75', undefined],
    [{ format: 'rating' }, '4', 4],
    [{ format: 'rating' }, '0', null],
    [{ format: 'rating' }, '6', undefined],
    [{ format: 'rating', max: 10 }, '6', 6],
    [{ format: 'rating' }, '2.5', undefined],
  ])('a number with %j: %j', (options, text, expected) => {
    expect(parseCell(field('NUMBER', options), text)).toBe(expected);
  });

  it('reads a time without a zone as the one of this computer', () => {
    const time = new Date(2026, 11, 31, 9, 30).toISOString();
    expect(parseCell(field('DATETIME'), '2026-12-31 9:30')).toBe(time);
    expect(formatCell(field('DATETIME'), time)).toBe('2026-12-31 09:30');
  });

  it.each<[FieldType, CellValue, FieldOptions?]>([
    ['TEXT', 'a\t"b"\nc'],
    ['TEXT', null],
    ['NUMBER', 0.1],
    ['NUMBER', 1e21],
    ['DATE', '2026-12-31'],
    ['CHECKBOX', true],
    ['CHECKBOX', false],
    ['SELECT', 'opt_1'],
    ['MULTISELECT', ['opt_2', 'opt_1']],
    ['DATETIME', '2026-12-31T09:30:15.000Z'],
    ['NUMBER', 0.07, { format: 'percent' }],
    ['NUMBER', 1234.5678, { format: 'currency', currency: 'INR', decimals: 2 }],
    ['NUMBER', 5415, { format: 'duration' }],
  ])('reads back what formatCell writes: %s %j %j', (type, value, options) => {
    const column = field(type, options);
    expect(parseCell(column, formatCell(column, value))).toEqual(value);
  });
});

describe('showCell', () => {
  it.each<[FieldOptions, number, string]>([
    [{}, 1250.5, '1250.5'],
    [{ decimals: 2 }, 1250.5, '1,250.50'],
    [{ format: 'currency', currency: 'USD' }, 1250.5, '$1,250.50'],
    [{ format: 'currency', currency: 'USD', decimals: 0 }, 1250.5, '$1,251'],
    [{ format: 'percent' }, 0.125, '12.5%'],
    [{ format: 'percent', decimals: 0 }, 0.07, '7%'],
    [{ format: 'duration' }, 5400, '1:30'],
    [{ format: 'rating' }, 4, '4'],
  ])('a number with %j', (options, value, expected) => {
    expect(showCell(field('NUMBER', options), value)).toBe(expected);
  });

  it('shows lists and names', () => {
    const lookup = { ...field('LOOKUP'), result: { type: 'NUMBER', options: { decimals: 1 } } };
    expect(showCell(lookup as Field, [1, 2.25])).toBe('1.0, 2.3');
    const links = [
      { id: 'rec_1', name: 'Acme' },
      { id: 'rec_2', name: 'Oak' },
    ];
    expect(showCell(field('LINK'), links)).toBe('Acme, Oak');
    expect(showCell(field('CREATED_BY'), links[0]!)).toBe('Acme');
  });
});

it('reads what a computed field is compared with', () => {
  const formula = { ...field('FORMULA'), result: { type: 'NUMBER', options: {} } } as Field;
  expect(parseText(formula, '1,250')).toBe(1250);
  expect(parseText(formula, 'many')).toBeUndefined();
  expect(parseText(field('LINK'), 'Acme')).toBe('Acme');
});
