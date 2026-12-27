import { toPlan } from './plan.js';

const text = (name: string) => ({ name, type: 'TEXT' as const, choices: [] });

describe('toPlan', () => {
  it('turns texts into values of their fields', () => {
    const plan = toPlan({
      name: ' Studio CRM ',
      tables: [
        {
          name: 'Clients',
          fields: [
            { name: 'Budget', type: 'NUMBER', choices: [] },
            { name: 'Since', type: 'DATE', choices: [] },
            { name: 'Active', type: 'CHECKBOX', choices: [] },
            { name: 'Stage', type: 'SELECT', choices: ['Lead', 'Customer'] },
            text('Notes'),
          ],
          records: [
            ['Harbor Coffee', '1250.5', '2026-12-31', 'true', 'customer', 'Likes tea'],
            ['Oak Clinic', 'a lot', 'soon', '', 'Lost', ''],
            ['Weber Bikes'],
          ],
        },
      ],
    });
    expect(plan.name).toBe('Studio CRM');
    expect(plan.tables[0]!.rows).toEqual([
      ['Harbor Coffee', 1250.5, '2026-12-31', true, 'Customer', 'Likes tea'],
      ['Oak Clinic', null, null, false, null, null],
      ['Weber Bikes', null, null, false, null, null],
    ]);
  });

  it('leaves out what could not be created', () => {
    const { name, tables } = toPlan({
      name: '\n',
      tables: [
        {
          name: '',
          fields: [
            text('name'),
            text('City\nand street'),
            text(' '),
            text('CITY AND STREET'),
            { name: 'Kind', type: 'SELECT', choices: ['A', 'a', '', 'B'] },
            { name: 'Mood', type: 'SELECT', choices: [' '] },
            { name: 'Size', type: 'NUMBER', choices: ['S', 'M'] },
          ],
          records: [['One', 'x', 'Berlin', 'x', 'x', 'B', 'Good', '7']],
        },
        ...Array.from({ length: 9 }, () => ({
          name: 'x'.repeat(300),
          fields: Array.from({ length: 40 }, (_, index) => text(`Field ${index}`)),
          records: Array.from({ length: 40 }, () => ['One']),
        })),
      ],
    });
    expect(name).toBe('Untitled base');
    expect(tables[0]).toEqual({
      name: 'Table 1',
      fields: [
        text('City and street'),
        { name: 'Kind', type: 'SELECT', choices: ['A', 'B'] },
        text('Mood'),
        { name: 'Size', type: 'NUMBER', choices: [] },
      ],
      // Each value stays with its field.
      rows: [['One', 'Berlin', 'B', 'Good', 7]],
    });
    expect(tables).toHaveLength(5);
    expect(tables[1]!.name).toHaveLength(100);
    expect(tables[1]!.fields).toHaveLength(15);
    expect(tables[1]!.rows).toHaveLength(5);
  });
});
