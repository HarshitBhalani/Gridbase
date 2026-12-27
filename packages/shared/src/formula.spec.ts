import { describe, expect, it } from 'vitest';
import {
  blankField,
  fieldOptionsInput,
  MAX_FORMULA_LENGTH,
  type Field,
  type FieldType,
  type ResultType,
} from './fields.js';
import {
  FORMULA_FUNCTIONS,
  formulaFields,
  formulaReference,
  formulaReferences,
  parseFormula,
  showFormula,
  splitDateFormat,
  storeFormula,
  type FormulaField,
  type FormulaNode,
} from './formula.js';

const id = (index: number) => `fld_${String(index).padStart(16, '0')}`;
const fields: FormulaField[] = (
  [
    ['Name', 'TEXT'],
    ['Price', 'NUMBER'],
    ['Due', 'DATE'],
    ['Start', 'DATETIME'],
    ['Paid', 'CHECKBOX'],
    ['Open', undefined],
    ['a}b\\', 'NUMBER'],
    [id(1), 'TEXT'],
  ] as const
).map(([name, type], index) => ({ id: id(index), name, type }));

/** Writes a tree with brackets, so that it can be compared at a glance. */
function tree(node: FormulaNode): string {
  if (node.kind === 'value') return JSON.stringify(node.value);
  if (node.kind === 'field') return fields.find((field) => field.id === node.fieldId)!.name;
  return `${node.name}(${node.args.map(tree).join(', ')})`;
}
function read(text: string) {
  const parsed = parseFormula(text, fields);
  return parsed.ok ? tree(parsed.node) : `${parsed.at}: ${parsed.message}`;
}
const typeOf = (text: string) => {
  const parsed = parseFormula(text, fields);
  return parsed.ok ? parsed.type : parsed.message;
};

describe('parseFormula', () => {
  it.each([
    ['1 + 2 * 3', '+(1, *(2, 3))'],
    ['(1 + 2) * 3', '*(+(1, 2), 3)'],
    ['1 - 2 - {Price}', '+(1, -2, -(Price))'],
    ['8 / 4 / 2', '/(/(8, 4), 2)'],
    ['--{Price} * -.5e1', '*(-(-(Price)), -5)'],
    ['1 + 2 & "a" & \'b\' = "3ab"', '=(&(TEXT(+(1, 2)), "a", "b"), "3ab")'],
    ['{price}*{ PRICE }', '*(Price, Price)'],
    [`{${id(1)}} + 1`, '+(Price, 1)'],
    [String.raw`{a\}b\\}`, 'a}b\\'],
    [String.raw`"a\"b\\c\n\d" & 'it\'s'`, String.raw`&("a\"b\\c\n\\d", "it's")`],
    ['sum(1; 2, 3)', 'SUM(1, 2, 3)'],
    ['true', 'true'],
    ['FALSE()', 'false'],
    ['1 <> 2', '!=(1, 2)'],
    ['if({Paid}, 1)', 'IF(Paid, 1, null)'],
    ['IF({Paid}, "", 5)', 'IF(Paid, null, 5)'],
    ['IF({Name}, 1, 2)', 'IF(!=(Name, null), 1, 2)'],
    ['IF({Price}, 1, 2)', 'IF(!=(Price, 0), 1, 2)'],
    ['BLANK()', 'null'],
    ['{Due} + 7', 'DATEADD(Due, 7, "days")'],
    ['{Due} - 7', 'DATEADD(Due, -7, "days")'],
    ['{Due} > "2026-12-31"', '>(Due, "2026-12-31")'],
    ['{Start} = {Due}', '=(DATE(Start), Due)'],
    ['MAX({Start}, {Due})', 'MAX(Start, DATETIME(Due))'],
    ['DATEADD({Due}, 1, "Month")', 'DATEADD(Due, 1, "months")'],
    ['DATEADD({Due}, 1, "hour")', 'DATEADD(DATETIME(Due), 1, "hours")'],
    ['DATEDIFF({Start}, {Due}, "days")', 'DATEDIFF(DATE(Start), Due, "days")'],
    ['DATE("2026-12-31")', '"2026-12-31"'],
    ['LEN({Price})', 'LEN(TEXT(Price))'],
    ['SWITCH({Name}, "a", 1, 2)', 'SWITCH(Name, "a", 1, 2)'],
    ['SWITCH({Name}, "a", 1, "b", 2)', 'SWITCH(Name, "a", 1, "b", 2, null)'],
  ])('%s', (text, expected) => {
    expect(read(text)).toBe(expected);
  });

  it.each([
    ['', '0: Enter a formula'],
    ['=1', '0: Leave out the = at the start'],
    ['1 +', '3: Something is missing after “+”'],
    ['* 2', '0: Something is missing before “*”'],
    ['{Prise} * 2', '0: There is no field “Prise”'],
    [`{fld_${'x'.repeat(16)}}`, '0: This field does not exist any more'],
    ['{Open}', '0: “Open” cannot be used in a formula'],
    ['Price * 2', '0: Put fields in braces: {Price}'],
    ['SUM(1, {Name})', '7: SUM needs numbers, but “Name” is text'],
    ['{Name} + 1', '0: + needs numbers, but “Name” is text. Use & to join text'],
    ['{Paid} * 2', '0: * needs numbers, but “Paid” is a checkbox'],
    ['ROUND("a")', '6: ROUND needs a number, but "a" is text'],
    ['SUM(1, 2', '3: A closing bracket is missing'],
    ['SUM(', '3: A closing bracket is missing'],
    ['1)', '1: This closing bracket has no opening one'],
    ['1 2', '2: An operator such as + or & is missing here'],
    ['"abc', '0: A closing quote is missing'],
    ['1 + {Price', '4: A closing brace is missing'],
    ['1 == 1', '2: Use = instead of =='],
    ['{Paid} AND {Paid}', '7: Write AND(first, second) instead of first AND second'],
    ['FOO(1)', '0: There is no function “FOO”'],
    ['TODAY', '0: Brackets are missing: TODAY()'],
    ['LEFT("a")', '8: A value is missing: LEFT(text, count)'],
    ['ROUND(1, 2, 3)', '12: There are too many values: ROUND(number, [digits])'],
    ['{Due} - {Due}', '8: Use DATEDIFF(from, to, "days") to count the days between two dates'],
    ['HOUR({Due})', '5: HOUR needs a date with a time, but “Due” is a date'],
    ['YEAR("soon")', '5: YEAR needs a date, but "soon" is text. Write dates like "2026-12-31"'],
    [
      '{Price} = "1"',
      '10: = needs values of the same kind, but “Price” is a number and "1" is text',
    ],
    ['{Name} < 5', '0: < needs numbers or dates, but “Name” is text'],
    [
      'FORMATDATE({Due}, "YYYY x")',
      '18: FORMATDATE does not know “x”. Put text in square brackets',
    ],
    ['1e999', '0: This number is too large'],
    ['1 + 😀', '4: “😀” does not belong here'],
    ['"a\0"', '2: This character does not work in a formula'],
  ])('explains %j', (text, expected) => {
    expect(read(text)).toBe(expected);
  });

  it.each<[string, ResultType]>([
    ['BLANK()', 'TEXT'],
    ['{Due} + 1', 'DATE'],
    ['NOW()', 'DATETIME'],
    ['{Price} > 1', 'CHECKBOX'],
    ['IF({Paid}, {Due}, {Start})', 'DATETIME'],
  ])('%s gives %s', (text, type) => {
    expect(typeOf(text)).toBe(type);
  });

  it('limits the size', () => {
    expect(typeOf('('.repeat(5000))).toMatch(/nested/);
    expect(typeOf('-'.repeat(5000))).toMatch(/nested/);
    expect(typeOf(`1${'+1'.repeat(500)}`)).toMatch(/too long/);
    expect(typeOf(`1${'+1'.repeat(150)}`)).toBe('NUMBER');
    const accepts = (length: number) =>
      fieldOptionsInput.safeParse({ formula: '1'.repeat(length) }).success;
    expect(accepts(MAX_FORMULA_LENGTH)).toBe(true);
    expect(accepts(MAX_FORMULA_LENGTH + 1)).toBe(false);
  });

  it('says which fields are used', () => {
    expect(parseFormula('{Price} + {price} & {Name}', fields)).toMatchObject({
      fieldIds: [id(1), id(0)],
    });
  });

  it('understands every example of the help', () => {
    for (const { name, example } of FORMULA_FUNCTIONS.flatMap(({ functions }) => functions)) {
      const used = formulaReferences(example).map((field, index): FormulaField => {
        const type = /Due|Start|End|Birthday/.test(field)
          ? 'DATETIME'
          : /Paid/.test(field)
            ? 'CHECKBOX'
            : /Name|Status|name|Size|Email|Code|Phone|Notes/.test(field)
              ? 'TEXT'
              : 'NUMBER';
        return { id: id(index), name: field, type };
      });
      expect([name, parseFormula(example, used)]).toMatchObject([name, { ok: true }]);
      expect(example).toContain(`${name}(`);
    }
  });
});

describe('names and IDs', () => {
  it('stores IDs and shows names, and keeps the rest', () => {
    const typed = String.raw`  {price}  +{a\}b\\} & "{Price}" & '{Name}' & {Gone} & {Name`;
    const stored = String.raw`  {${id(1)}}  +{${id(6)}} & "{Price}" & '{Name}' & {Gone} & {Name`;
    expect(storeFormula(typed, fields)).toBe(stored);
    expect(showFormula(stored, fields)).toBe(typed.replace('price', 'Price'));
    expect(showFormula('{fld_gone}', fields)).toBe('{fld_gone}');
  });

  it('does not show a name that means another field', () => {
    expect(showFormula(`{${id(7)}}`, fields)).toBe(`{${id(7)}}`);
  });

  it('finds references', () => {
    expect(formulaReferences('{A} & {A} "{B}" {C')).toEqual(['A']);
    expect(formulaReferences(formulaReference('a}b\\'))).toEqual(['a}b\\']);
  });

  it('knows what each field is in a formula', () => {
    const typeFor = (type: FieldType, result?: Field['result']) =>
      formulaFields([{ ...blankField(type), result }])[0]!.type;
    expect(typeFor('SELECT')).toBe('TEXT');
    expect(typeFor('LINK')).toBe('TEXT');
    expect(typeFor('AUTONUMBER')).toBe('NUMBER');
    expect(typeFor('CREATED_AT')).toBe('DATETIME');
    expect(typeFor('ROLLUP', { type: 'DATE', options: {} })).toBe('DATE');
    expect(typeFor('LOOKUP', { type: 'DATE', options: {} })).toBe('TEXT');
    expect(typeFor('BUTTON')).toBeUndefined();
  });
});

it('takes date formats apart', () => {
  expect(splitDateFormat('yyyy-MM[ at ]HH')).toEqual([
    { part: 'YYYY' },
    { text: '-' },
    { part: 'MM' },
    { text: ' at ' },
    { part: 'HH' },
  ]);
  expect(splitDateFormat('MMMMM')).toBe('MMMMM');
  expect(splitDateFormat('YYYY [')).toEqual([{ part: 'YYYY' }, { text: ' ' }, { text: '[' }]);
});
