import type { Field, FieldType, TableRecord } from '@gridbase/shared';
import { fillQuestion, toCells } from './fill.js';

const field = (
  id: string,
  type: FieldType,
  names: string[] = [],
  options: Field['options'] = {},
): Field => ({
  id,
  name: id,
  type,
  width: 200,
  choices: names.map((name, index) => ({ id: `opt_${index}`, name })),
  options,
});
const record = (id: string, values: TableRecord['values'] = {}): TableRecord => ({
  id,
  createdAt: '',
  updatedAt: '',
  values,
});

describe('fillQuestion', () => {
  const task = { table: 'Leads', instruction: 'Guess the country' };

  it('contains the chosen fields, as people see them', () => {
    const file = { id: 'file_1', name: 'offer.pdf', type: 'application/pdf', size: 1 };
    const { content } = fillQuestion({
      ...task,
      field: field('Country', 'TEXT'),
      read: [field('Stage', 'SELECT', ['Lead']), field('Files', 'FILES'), field('Notes', 'TEXT')],
      records: [
        record('rec_1', { Stage: 'opt_0', Files: [file], Notes: null, Secret: 'hidden' }),
        record('rec_2', { Notes: 'x'.repeat(20_000) }),
      ],
    });
    const rows = JSON.parse(/<records>\n(.*)\n<\/records>/.exec(content)![1]!);
    expect(rows).toEqual([
      { record: 1, values: { Stage: 'Lead', Files: 'offer.pdf' } },
      { record: 2, values: { Notes: 'x'.repeat(10_000) } },
    ]);
    expect(content).toContain('<wanted>\nGuess the country\n</wanted>');
  });

  it('refuses what cannot work', () => {
    const records = Array.from({ length: 10 }, () => record('rec_1', { A: 'x'.repeat(10_000) }));
    const read = [field('A', 'TEXT')];
    const ask = (target: Field) => () => fillQuestion({ ...task, field: target, read, records });
    expect(ask(field('B', 'TEXT'))).toThrow('too much text');
    records.length = 5;
    expect(ask(field('B', 'TEXT'))).not.toThrow();
    expect(ask(field('B', 'SELECT'))).toThrow('B has no choices yet');
    expect(ask(field('B', 'MULTISELECT'))).toThrow('B has no choices yet');
    expect(ask(field('B', 'FILES'))).toThrow('cannot make files');
    expect(ask(field('B', 'USER'))).toThrow('cannot choose people');
    expect(ask(field('B', 'LINK'))).toThrow('cannot link records');
    for (const type of ['FORMULA', 'ROLLUP', 'LOOKUP', 'BUTTON', 'AUTONUMBER'] as const) {
      expect(ask(field('B', type))).toThrow('Gridbase works out B');
    }
  });

  it('shows formats as people know them, and times as they are stored', () => {
    const { content } = fillQuestion({
      ...task,
      field: field('Stars', 'NUMBER', [], { format: 'rating' }),
      read: [
        field('Part', 'NUMBER', [], { format: 'percent' }),
        field('Tags', 'MULTISELECT', ['Web', 'Print']),
        field('Client', 'LINK'),
        field('At', 'DATETIME'),
      ],
      records: [
        record('rec_1', {
          Part: 0.25,
          Tags: ['opt_1', 'opt_0'],
          Client: [{ id: 'rec_9', name: 'Oak' }],
          At: '2026-12-31T09:30:00.000Z',
        }),
      ],
    });
    expect(content).toContain('"type":"NUMBER","format":"rating","max":5');
    expect(content).toContain(
      '{"Part":"25%","Tags":"Print, Web","Client":"Oak","At":"2026-12-31T09:30:00.000Z"}',
    );
  });
});

describe('toCells', () => {
  const records = [record('rec_1'), record('rec_2'), record('rec_3')];
  const cells = (target: Field, ...values: (string | number | boolean | string[] | null)[]) =>
    toCells(target, records, {
      cells: values.map((value, index) => ({ record: index + 1, value })),
    }).cells;

  it('keeps values that fit the field', () => {
    expect(cells(field('A', 'DATE'), '2026-12-31', '2026-02-30', null)).toEqual([
      { id: 'rec_1', value: '2026-12-31' },
    ]);
    expect(cells(field('A', 'SELECT', ['Hot', 'Cold']), 'Cold', 'Warm')).toEqual([
      { id: 'rec_1', value: 'opt_1' },
    ]);
    // Capital letters can come back different.
    expect(cells(field('A', 'SELECT', ['hot', 'Hot']), 'Hot', 'HOT')).toEqual([
      { id: 'rec_1', value: 'opt_1' },
      { id: 'rec_2', value: 'opt_0' },
    ]);
    const tags = field('A', 'MULTISELECT', ['Web', 'Print']);
    expect(cells(tags, ['print', 'Radio', 'Print', 'Web'], ['Radio'], [])).toEqual([
      { id: 'rec_1', value: ['opt_1', 'opt_0'] },
    ]);
    expect(cells(field('A', 'DATETIME'), '2026-12-31T09:30:00Z', 'soon')).toEqual([
      { id: 'rec_1', value: '2026-12-31T09:30:00.000Z' },
    ]);
    expect(cells(field('A', 'NUMBER', [], { format: 'rating' }), 4, 9, 2.5)).toEqual([
      { id: 'rec_1', value: 4 },
    ]);
    expect(cells(field('A', 'CHECKBOX'), true, false, null)).toEqual([
      { id: 'rec_1', value: true },
      { id: 'rec_2', value: false },
    ]);
    expect(cells(field('A', 'TEXT'), '', 'a\0b', 'ok')).toEqual([{ id: 'rec_3', value: 'ok' }]);
  });

  it('ignores records that were not asked for', () => {
    const answer = [0, 4, 1.5, -1, 2].map((number) => ({ record: number, value: 7 }));
    expect(toCells(field('A', 'NUMBER'), records, { cells: answer }).cells).toEqual([
      { id: 'rec_2', value: 7 },
    ]);
  });
});
