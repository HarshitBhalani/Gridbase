import type { Field, FieldType, TableRecord } from '@gridbase/shared';
import { fillQuestion, toCells } from './fill.js';

const field = (id: string, type: FieldType, names: string[] = []): Field => ({
  id,
  name: id,
  type,
  width: 200,
  choices: names.map((name, index) => ({ id: `opt_${index}`, name })),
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
    expect(ask(field('B', 'FILES'))).toThrow('cannot make files');
  });
});

describe('toCells', () => {
  const records = [record('rec_1'), record('rec_2'), record('rec_3')];
  const cells = (target: Field, ...values: (string | number | boolean | null)[]) =>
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
