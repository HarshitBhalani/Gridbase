import { blankField, type FieldOptions, type FieldType } from '@gridbase/shared';
import { createValueParser } from './field-values.js';

const CHOICE = { id: 'opt_aaaaaaaaaaaaaaaa', name: 'Active' };
const [A, B] = [{ id: 'rec_aaaaaaaaaaaaaaaa' }, { id: 'rec_bbbbbbbbbbbbbbbb' }];

function parse(type: FieldType, value: unknown, options: FieldOptions = {}) {
  const field = { ...blankField(type, [CHOICE]), id: 'fld_1', name: 'Field', options };
  return createValueParser([field])({ fld_1: value }).fld_1;
}

describe('createValueParser', () => {
  it.each<[FieldType, unknown, unknown]>([
    ['TEXT', 'नमस्ते 👋', 'नमस्ते 👋'],
    ['TEXT', '', null],
    ['NUMBER', -1.5, -1.5],
    ['NUMBER', 0, 0],
    ['NUMBER', null, null],
    ['DATE', '2028-02-29', '2028-02-29'],
    ['CHECKBOX', true, true],
    ['CHECKBOX', null, false],
    ['SELECT', CHOICE.id, CHOICE.id],
    ['SELECT', null, null],
    ['DATETIME', '2026-12-31T09:30:00Z', '2026-12-31T09:30:00.000Z'],
    ['DATETIME', '2026-12-31T23:30:15.25-05:30', '2027-01-01T05:00:15.250Z'],
    ['MULTISELECT', [CHOICE.id], [CHOICE.id]],
    ['MULTISELECT', [], null],
    ['LINK', [{ ...A, name: 'Any' }, B], [A, B]],
    ['LINK', [], null],
    ['USER', { id: 'aB3-x', name: 'Any' }, { id: 'aB3-x' }],
    ['USER', null, null],
  ])('%s accepts %j', (type, value, expected) => {
    expect(parse(type, value)).toEqual(expected);
  });

  it.each<[FieldType, unknown]>([
    ['TEXT', 5],
    ['TEXT', 'a\0b'],
    ['TEXT', 'x'.repeat(100_001)],
    ['NUMBER', '5'],
    ['NUMBER', Infinity],
    ['DATE', '2026-02-30'],
    ['DATE', '0000-01-01'],
    ['DATE', '31/12/2026'],
    ['CHECKBOX', 'true'],
    ['SELECT', 'Active'],
    ['SELECT', 'opt_bbbbbbbbbbbbbbbb'],
    ['DATETIME', '2026-12-31'],
    ['DATETIME', '2026-12-31T09:30:00'],
    // Out of the years 1 to 9999 in UTC.
    ['DATETIME', '0001-01-01T00:00:00+05:30'],
    ['DATETIME', '9999-12-31T23:59:59-05:30'],
    ['MULTISELECT', CHOICE.id],
    ['MULTISELECT', [CHOICE.id, CHOICE.id]],
    ['MULTISELECT', ['opt_bbbbbbbbbbbbbbbb']],
    ['LINK', A],
    ['LINK', ['rec_aaaaaaaaaaaaaaaa']],
    ['LINK', [A, A]],
    ['USER', 'aB3'],
    ['USER', { id: `x' or 1=1` }],
    ['FORMULA', 1],
    ['AUTONUMBER', 1],
    ['CREATED_BY', null],
  ])('%s rejects %j', (type, value) => {
    expect(() => parse(type, value)).toThrow(/^Field: /);
  });

  it('keeps ratings in their range, and links one record where there is room for one', () => {
    const rating = { format: 'rating', max: 3 } as const;
    expect([0, 1, 3].map((stars) => parse('NUMBER', stars, rating))).toEqual([null, 1, 3]);
    for (const stars of [-1, 4, 1.5])
      expect(() => parse('NUMBER', stars, rating)).toThrow('1 to 3');
    expect(parse('LINK', [A], { single: true })).toEqual([A]);
    expect(() => parse('LINK', [A, B], { single: true })).toThrow('one record only');
  });

  it('rejects unknown fields', () => {
    expect(() => createValueParser([])({ id: 'rec_1' })).toThrow('Unknown field: id');
  });
});
