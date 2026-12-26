import { describe, expect, it } from 'vitest';
import { formatCell, parseCell, parseTsv, toTsv } from './cell-text.js';
import type { CellValue, Field, FieldType } from './index.js';

const field = (type: FieldType): Field => ({
  id: 'fld_1',
  name: 'Field',
  type,
  width: 200,
  choices: type === 'SELECT' ? [{ id: 'opt_1', name: 'In progress' }] : [],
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
  ])('%s %j', (type, text, expected) => {
    expect(parseCell(field(type), text)).toBe(expected);
  });

  it.each<[FieldType, CellValue]>([
    ['TEXT', 'a\t"b"\nc'],
    ['TEXT', null],
    ['NUMBER', 0.1],
    ['NUMBER', 1e21],
    ['DATE', '2026-12-31'],
    ['CHECKBOX', true],
    ['CHECKBOX', false],
    ['SELECT', 'opt_1'],
  ])('reads back what formatCell writes: %s %j', (type, value) => {
    expect(parseCell(field(type), formatCell(field(type), value))).toBe(value);
  });
});

describe('TSV', () => {
  it.each([
    [
      [
        ['a', 'b'],
        ['c', ''],
      ],
    ],
    [
      [
        ['tab\there', 'line\nbreak', 'say "hi"'],
        ['', '', ''],
      ],
    ],
    [[['']]],
    [[['"start', 'end"', '""']]],
  ])('survives a round trip: %j', (rows) => {
    expect(parseTsv(toTsv(rows))).toEqual(rows);
  });

  it('reads Windows line breaks and ignores the last one', () => {
    expect(parseTsv('a\tb\r\nc\td\r\n')).toEqual([
      ['a', 'b'],
      ['c', 'd'],
    ]);
  });

  it('keeps quotes that do not wrap the whole cell', () => {
    expect(parseTsv('"12" pipe\tb')).toEqual([['"12" pipe', 'b']]);
    expect(parseTsv('5" pipe')).toEqual([['5" pipe']]);
    expect(parseTsv('"open')).toEqual([['"open']]);
  });
});
