import { toPlan } from './plan.js';

type Asked = Parameters<typeof toPlan>[0]['tables'][number]['fields'][number];

const text = (name: string) => ({ name, type: 'TEXT' as const, choices: [] });
/** As the model answers. */
const asked = (name: string, type: Asked['type'] = 'TEXT', more: Partial<Asked> = {}): Asked => ({
  name,
  type,
  choices: [],
  format: null,
  currency: null,
  linksTo: null,
  ...more,
});

describe('toPlan', () => {
  it('turns texts into values of their fields', () => {
    const plan = toPlan({
      name: ' Studio CRM ',
      tables: [
        {
          name: 'Clients',
          fields: [
            asked('Budget', 'NUMBER'),
            asked('Since', 'DATE'),
            asked('Active', 'CHECKBOX'),
            asked('Stage', 'SELECT', { choices: ['Lead', 'Customer'] }),
            asked('Notes'),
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

  it('knows formats, several choices and links between tables', () => {
    const { tables } = toPlan({
      name: 'Studio',
      tables: [
        {
          name: 'Clients',
          fields: [asked('Email', 'TEXT', { format: 'email' })],
          records: [['Oak, Ash & Co', 'oak@example.com'], ['Harbor Coffee']],
        },
        {
          name: 'Projects',
          fields: [
            asked('Client', 'LINK', { linksTo: 'clients' }),
            asked('Budget', 'NUMBER', { format: 'currency', currency: 'eur' }),
            asked('Done', 'NUMBER', { format: 'percent' }),
            asked('Fun', 'NUMBER', { format: 'rating' }),
            asked('Tags', 'MULTISELECT', { choices: ['Web', 'Print'] }),
            asked('Kickoff', 'DATETIME'),
          ],
          records: [
            [
              'A',
              'oak, ash & co',
              '1250.5',
              '25%',
              '4',
              'print, Radio, web',
              '2026-12-31T09:30:00Z',
            ],
            ['B', 'harbor coffee, Nobody', '', '', '9', '', 'soon'],
          ],
        },
      ],
    });
    expect(tables[0]!.fields[0]).toMatchObject({ type: 'TEXT', options: { format: 'email' } });
    expect(tables[1]).toEqual({
      name: 'Projects',
      fields: [
        { name: 'Client', type: 'LINK', choices: [], linksTo: 'Clients' },
        {
          name: 'Budget',
          type: 'NUMBER',
          choices: [],
          options: { format: 'currency', currency: 'EUR' },
        },
        { name: 'Done', type: 'NUMBER', choices: [], options: { format: 'percent' } },
        { name: 'Fun', type: 'NUMBER', choices: [], options: { format: 'rating' } },
        { name: 'Tags', type: 'MULTISELECT', choices: ['Web', 'Print'] },
        { name: 'Kickoff', type: 'DATETIME', choices: [] },
      ],
      rows: [
        ['A', ['Oak, Ash & Co'], 1250.5, 0.25, 4, ['Print', 'Web'], '2026-12-31T09:30:00.000Z'],
        ['B', ['Harbor Coffee'], null, null, null, null, null],
      ],
    });
  });

  it('makes a text of a link to nowhere, and drops formats that do not fit', () => {
    const { tables } = toPlan({
      name: 'Studio',
      tables: [
        {
          name: 'Projects',
          fields: [
            asked('Client', 'LINK', { linksTo: 'Clients' }),
            asked('Part of', 'LINK', { linksTo: 'Projects' }),
            asked('Size', 'NUMBER', { format: 'email' }),
            asked('Price', 'NUMBER', { format: 'currency', currency: 'dollars' }),
          ],
          records: [['A', 'Oak', 'B', '7', '8']],
        },
      ],
    });
    expect(tables[0]).toEqual({
      name: 'Projects',
      fields: [
        text('Client'),
        text('Part of'),
        { name: 'Size', type: 'NUMBER', choices: [] },
        { name: 'Price', type: 'NUMBER', choices: [] },
      ],
      rows: [['A', 'Oak', 'B', 7, 8]],
    });
  });

  it('leaves out what could not be created', () => {
    const { name, tables } = toPlan({
      name: '\n',
      tables: [
        {
          name: '',
          fields: [
            asked('name'),
            asked('City\nand street'),
            asked(' '),
            asked('CITY AND STREET'),
            asked('Kind', 'SELECT', { choices: ['A', 'a', '', 'B'] }),
            asked('Mood', 'SELECT', { choices: [' '] }),
            asked('Size', 'NUMBER', { choices: ['S', 'M'] }),
          ],
          records: [['One', 'x', 'Berlin', 'x', 'x', 'B', 'Good', '7']],
        },
        ...Array.from({ length: 9 }, () => ({
          name: 'x'.repeat(300),
          fields: Array.from({ length: 40 }, (_, index) => asked(`Field ${index}`)),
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
