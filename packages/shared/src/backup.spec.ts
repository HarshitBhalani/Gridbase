import { describe, expect, it } from 'vitest';
import { BACKUP_FORMAT, readBackup, type Backup, type BackupField } from './backup.js';

const id = (prefix: string, name: string) => `${prefix}_${name.padEnd(16, '0')}`;
const field = (name: string, type: BackupField['type'], more: Partial<BackupField> = {}) => ({
  id: id('fld', name),
  name,
  type,
  width: 200,
  choices: [],
  options: {},
  ...more,
});

const [clients, projects] = [id('tbl', 'clients'), id('tbl', 'projects')];
const [open, urgent] = [id('opt', 'open'), id('opt', 'urgent')];

const backup = (): Backup => ({
  format: BACKUP_FORMAT,
  version: 1,
  name: 'CRM',
  createdAt: '2026-12-27T10:00:00.000Z',
  forms: [
    {
      name: 'Contact',
      tableId: clients,
      content: {
        description: '',
        thanks: 'Thank you',
        questions: [{ fieldId: id('fld', 'name'), label: '', help: '', required: true }],
      },
    },
  ],
  interfaces: [
    { name: 'Overview', pages: [{ name: 'Page 1', content: { elements: [] }, published: true }] },
  ],
  automations: [
    { name: 'Tell us', tableId: projects, settings: { event: 'created', fieldIds: [], url: '' } },
  ],
  tables: [
    {
      id: clients,
      name: 'Clients',
      fields: [
        field('name', 'TEXT', { options: { format: 'email' } }),
        field('projects', 'LINK', {
          options: { tableId: projects, inverseId: id('fld', 'client') },
        }),
      ],
      views: [{ name: 'All', view: {}, layout: { type: 'grid' } }],
      records: [
        {
          id: id('rec', 'harbor'),
          values: { [id('fld', 'name')]: 'Harbor', [id('fld', 'projects')]: [id('rec', 'site')] },
        },
      ],
    },
    {
      id: projects,
      name: 'Projects',
      fields: [
        field('client', 'LINK', {
          options: { tableId: clients, inverseId: id('fld', 'projects'), single: true },
        }),
        field('budget', 'NUMBER', { options: { format: 'currency', currency: 'INR' } }),
        field('due', 'DATE'),
        field('start', 'DATETIME'),
        field('paid', 'CHECKBOX'),
        field('status', 'SELECT', { choices: [{ id: open, name: 'Open' }] }),
        field('tags', 'MULTISELECT', { choices: [{ id: urgent, name: 'Urgent' }] }),
        field('owner', 'USER'),
        field('files', 'FILES'),
        field('left', 'FORMULA', { options: { formula: '{budget} * 2' } }),
      ],
      views: [],
      records: [
        {
          id: id('rec', 'site'),
          values: {
            [id('fld', 'client')]: [id('rec', 'harbor')],
            [id('fld', 'budget')]: 4200.5,
            [id('fld', 'due')]: '2026-12-31',
            [id('fld', 'start')]: '2026-12-27T10:00:00.000Z',
            [id('fld', 'paid')]: true,
            [id('fld', 'status')]: open,
            [id('fld', 'tags')]: [urgent],
            [id('fld', 'owner')]: { id: 'aB3-x', name: 'Asha' },
            [id('fld', 'files')]: [
              { id: id('file', 'plan'), name: 'plan.pdf', type: 'application/pdf', size: 12 },
            ],
          },
        },
        { id: id('rec', 'empty'), values: {} },
      ],
    },
  ],
});

/** Reads a backup in which something was changed. */
const read = (change: (data: Backup) => void = () => {}) => {
  const data = backup();
  change(data);
  return readBackup(JSON.stringify(data));
};
const withCell = (name: string, value: unknown) => () =>
  read(({ tables }) => {
    Object.assign(tables[1]!.records[1]!.values, { [id('fld', name)]: value });
  });

describe('readBackup', () => {
  it('gives back everything that is in a backup', () => {
    expect(read()).toEqual(backup());
  });

  it('refuses files that are something else', () => {
    for (const text of ['', 'Name,City\nAsha,Pune', 'null', '[]', '{"name":"CRM"}']) {
      expect(() => readBackup(text)).toThrow('This file is not a backup of a base.');
    }
  });

  it('says when it is too old for a backup', () => {
    expect(() => read((data) => Object.assign(data, { version: 2, extra: true }))).toThrow(
      'newer version of Gridbase',
    );
  });

  it('names the place of a mistake', () => {
    expect(() => read(({ tables }) => (tables[1]!.name = ''))).toThrow(
      'This backup is damaged. tables.1.name: Enter a name',
    );
    expect(() => read((data) => Object.assign(data, { extra: 1 }))).toThrow('extra');
    expect(() => read(({ forms }) => Object.assign(forms[0]!, { token: 'x' }))).toThrow('token');
  });

  it('checks each cell against its field', () => {
    const wrong: [string, unknown][] = [
      ['client', ['rec_1']],
      ['client', [{ id: id('rec', 'harbor'), name: 'Harbor' }]],
      ['budget', '12'],
      ['due', '31.12.2026'],
      ['start', '2026-12-31'],
      ['paid', 'yes'],
      ['status', urgent],
      ['tags', [open]],
      ['owner', { id: '../x', name: 'Asha' }],
      ['files', [{ id: id('file', 'plan'), name: 'plan.pdf' }]],
      ['left', 3],
      ['unknown', 'x'],
      ['due', null],
    ];
    for (const [name, value] of wrong) {
      expect(withCell(name, value), `${name}: ${JSON.stringify(value)}`).toThrow(
        /damaged\. tables\.1\.records\.1\.values/,
      );
    }
    const text = JSON.stringify(backup()).replace('"values":{}', '"values":{"__proto__":{"a":1}}');
    expect(() => readBackup(text)).toThrow('__proto__');
  });

  it('checks fields and their options', () => {
    const wrong: [Partial<BackupField>, string][] = [
      [{ choices: [{ id: urgent, name: 'Urgent' }] }, 'A TEXT field has no choices'],
      [{ options: { format: 'currency' } }, 'A TEXT field cannot have the format "currency"'],
      [{ type: 'FORMULA' }, 'Enter a formula'],
      [{ type: 'LINK', options: { tableId: projects } }, 'A link needs a field on both sides'],
      [
        {
          type: 'SELECT',
          choices: [
            { id: open, name: 'Open' },
            { id: urgent, name: 'open' },
          ],
        },
        'Choices need different names',
      ],
    ];
    for (const [changes, message] of wrong) {
      const change = ({ tables }: Backup) =>
        Object.assign(tables[0]!.fields[0]!, { options: {} }, changes);
      expect(() => read(change)).toThrow(`tables.0.fields.0: ${message}`);
    }
  });

  it('refuses IDs that are used twice', () => {
    const twice = 'The same ID is in it twice.';
    expect(() => read(({ tables: [first, second] }) => (second!.id = first!.id))).toThrow(twice);
    expect(() =>
      read(({ tables: [first, second] }) => (second!.records[1]!.id = first!.records[0]!.id)),
    ).toThrow(twice);
  });
});
