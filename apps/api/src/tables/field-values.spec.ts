import type { Field, FieldType } from '@gridbase/shared';
import { createValueParser } from './field-values.js';

const CHOICE = { id: 'opt_aaaaaaaaaaaaaaaa', name: 'Active' };

function parse(type: FieldType, value: unknown) {
  const field: Field = {
    id: 'fld_1',
    name: 'Field',
    type,
    width: 200,
    choices: type === 'SELECT' ? [CHOICE] : [],
  };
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
  ])('%s accepts %j', (type, value, expected) => {
    expect(parse(type, value)).toBe(expected);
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
  ])('%s rejects %j', (type, value) => {
    expect(() => parse(type, value)).toThrow(/^Field: /);
  });

  it('rejects unknown fields', () => {
    expect(() => createValueParser([])({ id: 'rec_1' })).toThrow('Unknown field: id');
  });
});
