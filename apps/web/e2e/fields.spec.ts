import { expect, test, type Page } from '@playwright/test';
import { cell, openTable, ownAddress } from './support';

test.use(ownAddress());

/** Opens the dialog for a new field of this type. */
async function newField(page: Page, name: string, type: string) {
  await page.getByRole('button', { name: 'New field' }).click();
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill(name);
  await page.getByLabel('Type', { exact: true }).selectOption(type);
}

async function create(page: Page, name: string) {
  await page.getByRole('button', { name: 'Create field' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.getByRole('columnheader', { name, exact: true })).toBeVisible();
}

test('tables are linked, and fields calculate with the links', async ({ page }) => {
  const detail = await openTable(page, [], [{ Name: 'Website' }, { Name: 'Shop' }]);
  const projects = await detail();
  const api = async (method: 'get' | 'post' | 'patch', path: string, data?: object) => {
    const response = await page.request[method](`/api/${path}`, { data });
    expect(response.ok()).toBe(true);
    return response.json();
  };
  const clients = await api('post', `bases/${projects.baseId}/tables`, { name: 'Clients' });
  const { fields } = await api('get', `tables/${clients.id}`);
  const [acme] = await api('post', `tables/${clients.id}/records`, {
    records: [{ values: { [fields[0].id]: 'Acme' } }],
  });
  await page.reload();

  await newField(page, 'Budget', 'Currency');
  await page.getByLabel('Currency', { exact: true }).selectOption('USD');
  await create(page, 'Budget');
  for (const [row, amount] of ['1200', '300'].entries()) {
    await cell(page, row, 1).click();
    await page.keyboard.type(amount);
    await page.keyboard.press('Enter');
  }
  await expect(cell(page, 0, 1)).toHaveText('$1,200.00');
  await expect(cell(page, 1, 1)).toHaveText('$300.00');

  // The fields that read links need one first.
  await newField(page, 'Client', 'Lookup');
  await expect(page.getByRole('button', { name: 'Create field' })).toBeDisabled();
  await page.getByRole('button', { name: 'Add linked records' }).click();
  await page.getByLabel('Table', { exact: true }).selectOption('Clients');
  await page.getByLabel('Only one record per cell').check();
  await expect(page.getByLabel('Name of the field in “Clients”')).toHaveValue('Projects');
  await create(page, 'Client');

  await newField(page, 'Tax', 'Formula');
  await page.getByRole('button', { name: 'Insert a field' }).click();
  await page.getByRole('menuitem', { name: 'Budget' }).click();
  const formula = page.getByRole('textbox', { name: 'Formula' });
  await expect(formula).toBeFocused();
  await page.keyboard.type(' * ');
  await expect(formula).toHaveAttribute('aria-invalid', 'true');
  await page.keyboard.type('0.1');
  await expect(formula).toHaveValue('{Budget} * 0.1');
  await expect(page.getByText('The result is a number.')).toBeVisible();
  await create(page, 'Tax');
  await expect(cell(page, 0, 3)).toHaveText('120');

  const link = (await detail()).fields.find(({ name }) => name === 'Client')!;
  const { records } = await api('post', `tables/${projects.id}/records/query`, {});
  await api('patch', `tables/${projects.id}/records`, {
    records: records.map(({ id }: { id: string }) => ({
      id,
      values: { [link.id]: [{ id: acme.id }] },
    })),
  });

  // The other side, with a sum that looks like the amounts it is made of.
  await page.goto(`/app/tables/${clients.id}`);
  await expect(page.getByRole('columnheader', { name: 'Projects', exact: true })).toBeVisible();
  await expect(cell(page, 0, 1)).toContainText('Website');
  await expect(cell(page, 0, 1)).toContainText('Shop');
  await newField(page, 'Total', 'Rollup');
  await page.getByLabel('Field to calculate with').selectOption('Budget');
  await page.getByLabel('Calculate', { exact: true }).selectOption('Sum');
  await create(page, 'Total');
  await expect(cell(page, 0, 2)).toHaveText('$1,500.00');
});
