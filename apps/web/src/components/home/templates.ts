import {
  hasChoices,
  isComputed,
  uniqueName,
  type CellValue,
  type Field,
  type PlannedField,
  type TableDetail,
  type TablePlan,
  type TableRecord,
} from '@gridbase/shared';
import {
  BriefcaseBusiness,
  CalendarDays,
  Contact,
  Package,
  Receipt,
  SquareKanban,
} from 'lucide-react';
import { api } from '@/lib/api';
import { usualCurrency } from '@/lib/currencies';

/** A date some days from now, so that samples never look old. */
function day(offset: number) {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part) => String(part).padStart(2, '0'))
    .join('-');
}

const money = (name: string): PlannedField => ({
  name,
  type: 'NUMBER',
  options: { format: 'currency', currency: usualCurrency() },
});
const email: PlannedField = { name: 'Email', type: 'TEXT', options: { format: 'email' } };

export const BLANK: TablePlan = {
  name: 'Table 1',
  fields: [
    { name: 'Notes', type: 'TEXT' },
    { name: 'Status', type: 'SELECT', choices: ['To do', 'In progress', 'Done'] },
  ],
  rows: [[null], [null], [null]],
};

export const TEMPLATES = [
  {
    name: 'Projects',
    text: 'Status, owner and due date',
    icon: SquareKanban,
    tables: (): TablePlan[] => [
      {
        name: 'Projects',
        fields: [
          { name: 'Status', type: 'SELECT', choices: ['Planned', 'Active', 'On hold', 'Done'] },
          { name: 'Owner', type: 'TEXT' },
          { name: 'Due', type: 'DATE' },
          money('Budget'),
          { name: 'Notes', type: 'TEXT' },
        ],
        rows: [
          ['New website', 'Active', 'Asha', day(21), 4200, 'Design is approved'],
          ['Mobile app', 'Planned', 'Ravi', day(60), 9800, null],
          ['Brand refresh', 'On hold', 'Mira', day(35), 1500, 'Waiting for the logo'],
          ['Data export', 'Done', 'Asha', day(-7), 600, null],
        ],
      },
    ],
  },
  {
    name: 'Client work',
    text: 'Clients, projects and invoices',
    icon: BriefcaseBusiness,
    tables: (): TablePlan[] => [
      {
        name: 'Clients',
        fields: [
          { name: 'Contact', type: 'TEXT' },
          email,
          { name: 'Projects', type: 'LINK', linksTo: 'Projects' },
          {
            name: 'Total budget',
            type: 'ROLLUP',
            options: { linkId: 'Projects', sourceId: 'Budget', calculation: 'sum' },
          },
        ],
        rows: [
          ['Harbor Coffee', 'Nina Shah', 'nina@example.com'],
          ['Weber Bikes', 'Tom Weber', 'tom@example.com'],
          ['Oak Clinic', 'Leila Haddad', 'leila@example.com'],
        ],
      },
      {
        name: 'Projects',
        fields: [
          { name: 'Client', type: 'LINK', linksTo: 'Clients', options: { single: true } },
          { name: 'Status', type: 'SELECT', choices: ['Planned', 'Active', 'Done'] },
          money('Budget'),
          { name: 'Invoices', type: 'LINK', linksTo: 'Invoices' },
          {
            name: 'Invoiced',
            type: 'ROLLUP',
            options: { linkId: 'Invoices', sourceId: 'Amount', calculation: 'sum' },
          },
          {
            name: 'Left',
            type: 'FORMULA',
            options: { formula: '{Budget} - {Invoiced}', ...money('').options },
          },
        ],
        rows: [
          ['New website', 'Harbor Coffee', 'Active', 4200],
          ['Loyalty card', 'Harbor Coffee', 'Planned', 1800],
          ['Online shop', 'Weber Bikes', 'Active', 9800],
          ['Booking page', 'Oak Clinic', 'Done', 2400],
        ],
      },
      {
        name: 'Invoices',
        fields: [
          { name: 'Project', type: 'LINK', linksTo: 'Projects', options: { single: true } },
          money('Amount'),
          { name: 'Sent', type: 'DATE' },
          { name: 'Paid', type: 'CHECKBOX' },
        ],
        rows: [
          ['INV-001', 'New website', 2100, day(-30), true],
          ['INV-002', 'Online shop', 3500, day(-12), true],
          ['INV-003', 'Booking page', 2400, day(-9), false],
          ['INV-004', 'Online shop', 2800, day(-2), false],
        ],
      },
    ],
  },
  {
    name: 'Contacts',
    text: 'People, companies and stages',
    icon: Contact,
    tables: (): TablePlan[] => [
      {
        name: 'Contacts',
        fields: [
          { name: 'Company', type: 'TEXT' },
          email,
          { name: 'Phone', type: 'TEXT', options: { format: 'phone' } },
          { name: 'Stage', type: 'SELECT', choices: ['Lead', 'Talking', 'Customer', 'Lost'] },
          { name: 'Last contact', type: 'DATE' },
        ],
        rows: [
          ['Nina Shah', 'Harbor Coffee', 'nina@example.com', '+1 555 0101', 'Customer', day(-3)],
          ['Tom Weber', 'Weber Bikes', 'tom@example.com', '+1 555 0102', 'Talking', day(-1)],
          ['Leila Haddad', 'Oak Clinic', 'leila@example.com', null, 'Lead', null],
        ],
      },
    ],
  },
  {
    name: 'Inventory',
    text: 'Stock, categories and prices',
    icon: Package,
    tables: (): TablePlan[] => [
      {
        name: 'Products',
        fields: [
          { name: 'SKU', type: 'TEXT', options: { format: 'barcode' } },
          { name: 'Category', type: 'SELECT', choices: ['Lamps', 'Chairs', 'Tables'] },
          { name: 'In stock', type: 'NUMBER' },
          money('Price'),
          { name: 'Reorder', type: 'CHECKBOX' },
        ],
        rows: [
          ['Desk lamp', 'LA-101', 'Lamps', 42, 39.5, false],
          ['Floor lamp', 'LA-102', 'Lamps', 3, 89, true],
          ['Oak chair', 'CH-201', 'Chairs', 18, 129, false],
          ['Side table', 'TA-301', 'Tables', 0, 75, true],
        ],
      },
    ],
  },
  {
    name: 'Content plan',
    text: 'Posts, channels and dates',
    icon: CalendarDays,
    tables: (): TablePlan[] => [
      {
        name: 'Posts',
        fields: [
          { name: 'Channels', type: 'MULTISELECT', choices: ['Blog', 'Newsletter', 'Video'] },
          { name: 'Status', type: 'SELECT', choices: ['Idea', 'Writing', 'Review', 'Published'] },
          { name: 'Publish on', type: 'DATE' },
          { name: 'Author', type: 'TEXT' },
          { name: 'Draft', type: 'TEXT', options: { format: 'url' } },
        ],
        rows: [
          [
            'How we test releases',
            ['Blog', 'Newsletter'],
            'Writing',
            day(5),
            'Ravi',
            'https://example.com/drafts/releases',
          ],
          ['Monthly news', ['Newsletter'], 'Review', day(2), 'Asha'],
          ['Product tour', ['Video'], 'Idea', null, 'Mira'],
        ],
      },
    ],
  },
  {
    name: 'Expenses',
    text: 'Amounts, categories and receipts',
    icon: Receipt,
    tables: (): TablePlan[] => [
      {
        name: 'Expenses',
        fields: [
          money('Amount'),
          { name: 'Category', type: 'SELECT', choices: ['Software', 'Travel', 'Office'] },
          { name: 'Date', type: 'DATE' },
          { name: 'Paid back', type: 'CHECKBOX' },
        ],
        rows: [
          ['Hosting', 24, 'Software', day(-12), true],
          ['Train to the client', 58.4, 'Travel', day(-6), false],
          ['Printer paper', 12.9, 'Office', day(-2), false],
        ],
      },
    ],
  },
];

/**
 * Creates the tables in this order, and returns the ID of the first one. Fields of other fields
 * are given by name: `linkId` and `sourceId` of a lookup or rollup, and those in a formula. Such
 * a field can only read what is planned before it.
 */
export async function createFrom(baseId: string, ...plans: TablePlan[]) {
  const ids: string[] = [];
  for (const { name } of plans) ids.push((await api.createTable(baseId, name)).id);
  // Every step needs what the ones before have made.
  await Promise.all(plans.map((plan, index) => addPlainFields(ids[index]!, plan)));
  await addLinks(ids, plans);
  const tables: TableDetail[] = await Promise.all(ids.map((id) => api.getTable(id)));
  for (const [index, plan] of plans.entries()) await addComputedFields(tables, index, plan);
  await Promise.all(plans.map((plan, index) => keepOrder(tables[index]!, plan)));

  const records = await Promise.all(plans.map((plan, index) => addRecords(tables[index]!, plan)));
  for (const [index, plan] of plans.entries()) await linkRecords(tables, records, index, plan);
  return ids[0]!;
}

const named = <T extends { name: string }>(items: T[], name: unknown) =>
  items.find((item) => item.name === name);

async function addPlainFields(tableId: string, { fields }: TablePlan) {
  for (const { name, type, options, choices = [] } of fields) {
    if (type === 'LINK' || isComputed(type)) continue;
    await api.createField(tableId, {
      name,
      type,
      options,
      choices: hasChoices(type) ? choices.map((choice) => ({ name: choice })) : [],
    });
  }
}

/** Two fields that lead to each other's tables become both sides of the same links. */
async function addLinks(ids: string[], plans: TablePlan[]) {
  const links = plans
    .flatMap(({ fields }, from) =>
      fields
        .filter(({ type }) => type === 'LINK')
        .map((field) => ({
          field,
          from,
          to: plans.findIndex(({ name }) => name === field.linksTo),
        })),
    )
    // Only the side that is created keeps its options.
    .toSorted(
      (a, b) => Number(b.field.options?.single ?? 0) - Number(a.field.options?.single ?? 0),
    );
  while (links.length > 0) {
    const { field, from, to } = links.shift()!;
    if (to < 0) continue;
    const back = links.findIndex((other) => other.from === to && other.to === from);
    const [inverse] = back < 0 ? [] : links.splice(back, 1);
    const taken = ['Name', ...plans[to]!.fields.map(({ name }) => name)];
    await api.createField(ids[from]!, {
      name: field.name,
      type: 'LINK',
      options: { ...field.options, tableId: ids[to]! },
      inverseName: inverse?.field.name ?? uniqueName(plans[from]!.name, taken),
    });
  }
}

async function addComputedFields(tables: TableDetail[], index: number, { fields }: TablePlan) {
  const table = tables[index]!;
  for (const { name, type, options = {} } of fields) {
    if (!isComputed(type)) continue;
    const link = named(table.fields, options.linkId);
    const target = tables.find(({ id }) => id === link?.options.tableId);
    const source = target && named(target.fields, options.sourceId);
    table.fields.push(
      await api.createField(table.id, {
        name,
        type,
        options: { ...options, linkId: link?.id, sourceId: source?.id },
      }),
    );
  }
}

/** As planned, with the other sides of links at the end. */
async function keepOrder({ id, fields }: TableDetail, plan: TablePlan) {
  const [first, ...others] = fields;
  const placeOf = ({ name }: Field) => {
    const place = plan.fields.findIndex((field) => field.name === name);
    return place < 0 ? fields.length : place;
  };
  const wanted = [first!, ...others.toSorted((a, b) => placeOf(a) - placeOf(b))];
  if (wanted.every((field, index) => field === fields[index])) return;
  await api.reorderFields(
    id,
    wanted.map((field) => field.id),
  );
}

/** The fields of a table that have a value in the rows of its plan, in that order. */
const columnsOf = ({ fields }: TableDetail, plan: TablePlan) => [
  fields[0]!,
  ...plan.fields.map(({ name }) => named(fields, name)),
];

async function addRecords(table: TableDetail, plan: TablePlan): Promise<TableRecord[]> {
  if (plan.rows.length === 0) return [];
  const columns = columnsOf(table, plan);
  return api.createRecords(
    table.id,
    plan.rows.map((row) => ({
      values: Object.fromEntries(
        row.flatMap((value, index) => {
          const field = columns[index];
          if (!field || field.type === 'LINK' || isComputed(field.type)) return [];
          return [[field.id, toCell(field, value)]];
        }),
      ),
    })),
  );
}

/** Choices are given by name. */
function toCell({ type, choices }: Field, value: CellValue): CellValue {
  if (!hasChoices(type) || value === null) return value;
  const chosen = [value].flat().flatMap((name) => named(choices, name)?.id ?? []);
  return type === 'SELECT' ? (chosen[0] ?? null) : chosen;
}

/** Links are given by the names of the records, which exist now. */
async function linkRecords(
  tables: TableDetail[],
  records: TableRecord[][],
  index: number,
  plan: TablePlan,
) {
  const table = tables[index]!;
  const columns = columnsOf(table, plan);
  const changes = plan.rows.flatMap((row, position) => {
    const values = row.flatMap((value, column) => {
      const field = columns[column];
      if (field?.type !== 'LINK' || value === null) return [];
      const target = tables.findIndex(({ id }) => id === field.options.tableId);
      const nameId = tables[target]!.fields[0]!.id;
      const linked = [value].flat().flatMap((name) => {
        const record = records[target]!.find(({ values: { [nameId]: other } }) => other === name);
        return record ? [{ id: record.id, name: String(name) }] : [];
      });
      if (linked.length === 0) return [];
      return [[field.id, field.options.single ? linked.slice(0, 1) : linked] as const];
    });
    const { id } = records[index]![position]!;
    return values.length > 0 ? [{ id, values: Object.fromEntries(values) }] : [];
  });
  if (changes.length > 0) await api.updateRecords(table.id, changes);
}
