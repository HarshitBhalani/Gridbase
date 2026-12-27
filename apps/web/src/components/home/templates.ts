import type { TablePlan } from '@gridbase/shared';
import { CalendarDays, Contact, Package, Receipt, SquareKanban } from 'lucide-react';
import { api } from '@/lib/api';

/** A date some days from now, so that samples never look old. */
function day(offset: number) {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part) => String(part).padStart(2, '0'))
    .join('-');
}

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
    table: (): TablePlan => ({
      name: 'Projects',
      fields: [
        { name: 'Status', type: 'SELECT', choices: ['Planned', 'Active', 'On hold', 'Done'] },
        { name: 'Owner', type: 'TEXT' },
        { name: 'Due', type: 'DATE' },
        { name: 'Budget', type: 'NUMBER' },
        { name: 'Notes', type: 'TEXT' },
      ],
      rows: [
        ['New website', 'Active', 'Asha', day(21), 4200, 'Design is approved'],
        ['Mobile app', 'Planned', 'Ravi', day(60), 9800, null],
        ['Brand refresh', 'On hold', 'Mira', day(35), 1500, 'Waiting for the logo'],
        ['Data export', 'Done', 'Asha', day(-7), 600, null],
      ],
    }),
  },
  {
    name: 'Contacts',
    text: 'People, companies and stages',
    icon: Contact,
    table: (): TablePlan => ({
      name: 'Contacts',
      fields: [
        { name: 'Company', type: 'TEXT' },
        { name: 'Email', type: 'TEXT' },
        { name: 'Stage', type: 'SELECT', choices: ['Lead', 'Talking', 'Customer', 'Lost'] },
        { name: 'Last contact', type: 'DATE' },
      ],
      rows: [
        ['Nina Shah', 'Harbor Coffee', 'nina@example.com', 'Customer', day(-3)],
        ['Tom Weber', 'Weber Bikes', 'tom@example.com', 'Talking', day(-1)],
        ['Leila Haddad', 'Oak Clinic', 'leila@example.com', 'Lead', null],
      ],
    }),
  },
  {
    name: 'Inventory',
    text: 'Stock, categories and prices',
    icon: Package,
    table: (): TablePlan => ({
      name: 'Products',
      fields: [
        { name: 'SKU', type: 'TEXT' },
        { name: 'Category', type: 'SELECT', choices: ['Lamps', 'Chairs', 'Tables'] },
        { name: 'In stock', type: 'NUMBER' },
        { name: 'Price', type: 'NUMBER' },
        { name: 'Reorder', type: 'CHECKBOX' },
      ],
      rows: [
        ['Desk lamp', 'LA-101', 'Lamps', 42, 39.5, false],
        ['Floor lamp', 'LA-102', 'Lamps', 3, 89, true],
        ['Oak chair', 'CH-201', 'Chairs', 18, 129, false],
        ['Side table', 'TA-301', 'Tables', 0, 75, true],
      ],
    }),
  },
  {
    name: 'Content plan',
    text: 'Posts, channels and dates',
    icon: CalendarDays,
    table: (): TablePlan => ({
      name: 'Posts',
      fields: [
        { name: 'Channel', type: 'SELECT', choices: ['Blog', 'Newsletter', 'Video'] },
        { name: 'Status', type: 'SELECT', choices: ['Idea', 'Writing', 'Review', 'Published'] },
        { name: 'Publish on', type: 'DATE' },
        { name: 'Author', type: 'TEXT' },
      ],
      rows: [
        ['How we test releases', 'Blog', 'Writing', day(5), 'Ravi'],
        ['Monthly news', 'Newsletter', 'Review', day(2), 'Asha'],
        ['Product tour', 'Video', 'Idea', null, 'Mira'],
      ],
    }),
  },
  {
    name: 'Expenses',
    text: 'Amounts, categories and receipts',
    icon: Receipt,
    table: (): TablePlan => ({
      name: 'Expenses',
      fields: [
        { name: 'Amount', type: 'NUMBER' },
        { name: 'Category', type: 'SELECT', choices: ['Software', 'Travel', 'Office'] },
        { name: 'Date', type: 'DATE' },
        { name: 'Paid back', type: 'CHECKBOX' },
      ],
      rows: [
        ['Hosting', 24, 'Software', day(-12), true],
        ['Train to the client', 58.4, 'Travel', day(-6), false],
        ['Printer paper', 12.9, 'Office', day(-2), false],
      ],
    }),
  },
];

/** Creates the tables in this order, and returns the ID of the first one. */
export async function createFrom(baseId: string, ...plans: TablePlan[]) {
  const ids: string[] = [];
  for (const { name } of plans) ids.push((await api.createTable(baseId, name)).id);
  await Promise.all(plans.map((plan, index) => fillTable(ids[index]!, plan)));
  return ids[0]!;
}

async function fillTable(id: string, { fields, rows }: TablePlan) {
  for (const { choices = [], ...field } of fields) {
    await api.createField(id, { ...field, choices: choices.map((choice) => ({ name: choice })) });
  }
  if (rows.length === 0) return;
  const table = await api.getTable(id);
  await api.createRecords(
    id,
    rows.map((row) => ({
      values: Object.fromEntries(
        row.map((value, index) => {
          const field = table.fields[index]!;
          const choice = field.choices.find((other) => other.name === value);
          return [field.id, choice?.id ?? value];
        }),
      ),
    })),
  );
}
