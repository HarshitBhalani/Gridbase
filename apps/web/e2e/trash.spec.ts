import type { Field } from '@gridbase/shared';
import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { expectRows, openTable, ownAddress, reload } from './support';

test.use(ownAddress());

const tabs = (page: Page) => page.getByRole('navigation', { name: 'Tables' });
const inTrash = (page: Page) => page.getByRole('list', { name: 'Trash' }).getByRole('listitem');

async function choose(page: Page, name: string, item: string) {
  await page.getByRole('button', { name: `Options for ${name}` }).click();
  await page.getByRole('menuitem', { name: item }).click();
}

test('a deleted table can be brought back or deleted forever', async ({ page }) => {
  await openTable(page, [], [{ Name: 'Website' }]);
  await choose(page, 'CRM', 'Trash');
  await expect(page.getByText('Nothing was deleted from this base.')).toBeVisible();
  await page.keyboard.press('Escape');

  await choose(page, 'Projects', 'Delete');
  await page.getByRole('button', { name: 'Delete table' }).click();
  await expect(tabs(page).getByRole('link', { name: 'Projects' })).toBeHidden();
  await choose(page, 'CRM', 'Trash');
  await expect(inTrash(page)).toContainText('Table · Deleted just now by Asha · 30 days left');
  await page.getByRole('button', { name: 'Restore Projects' }).click();
  // The base opens the only table that it has.
  await expect(page.getByRole('dialog')).toBeHidden();
  await expectRows(page, [['Website']]);

  await choose(page, 'Projects', 'Delete');
  await page.getByRole('button', { name: 'Delete table' }).click();
  await choose(page, 'CRM', 'Trash');
  await page.getByRole('button', { name: 'Delete Projects forever' }).click();
  const question = page.getByRole('alertdialog');
  await expect(question).toContainText('This is final and cannot be undone.');
  await question.getByRole('button', { name: 'Delete forever' }).click();
  await expect(page.getByText('Nothing was deleted from this base.')).toBeVisible();
});

test('a deleted base can be brought back', async ({ page }) => {
  await openTable(page, [], [{ Name: 'Website' }]);
  await choose(page, 'CRM', 'Delete');
  await page.getByRole('button', { name: 'Delete base' }).click();
  await expect(page).toHaveURL('/app');
  await page.getByRole('link', { name: 'Trash' }).click();
  await expect(inTrash(page)).toContainText('Base in Agency');
  await page.getByRole('button', { name: 'Restore CRM' }).click();
  await page.getByRole('link', { name: 'Open the base' }).click();
  await expectRows(page, [['Website']]);
});

test('a backup becomes a new base with its links and formulas', async ({ page }) => {
  const table = await openTable(
    page,
    [{ name: 'Budget', type: 'NUMBER' }],
    [
      { Name: 'Website', Budget: 100 },
      { Name: 'App', Budget: 20 },
    ],
  );
  const post = async (path: string, data: object) => {
    const response = await page.request.post(`/api/${path}`, { data });
    expect(response.status()).toBe(201);
    return response.json();
  };
  const { id: tableId, baseId } = await table();
  const { id: clients } = await post(`bases/${baseId}/tables`, { name: 'Clients' });
  const link: Field = await post(`tables/${tableId}/fields`, {
    name: 'Client',
    type: 'LINK',
    options: { tableId: clients, single: true },
  });
  await post(`tables/${tableId}/fields`, {
    name: 'Double',
    type: 'FORMULA',
    options: { formula: '{Budget} * 2' },
  });
  const { fields } = await (await page.request.get(`/api/tables/${clients}`)).json();
  const [client] = await post(`tables/${clients}/records`, {
    records: [{ values: { [fields[0].id]: 'Harbor' } }],
  });
  const { records } = await (await page.request.get(`/api/tables/${tableId}/records`)).json();
  const linked = await page.request.patch(`/api/tables/${tableId}/records`, {
    data: { records: [{ id: records[0].id, values: { [link.id]: [{ id: client.id }] } }] },
  });
  expect(linked.ok()).toBe(true);
  await reload(page);

  await choose(page, 'CRM', 'Download a backup');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download', exact: true }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^CRM \d{4}-\d\d-\d\d\.gridbase\.json$/);
  const content = await readFile(await file.path());
  await expect(page.getByText('Saved 3 records as CRM')).toBeVisible();
  await page.keyboard.press('Escape');

  await page.goto('/app');
  await page.getByRole('button', { name: 'Create', exact: true }).click();
  await page.getByText('Backup file', { exact: true }).click();
  const chooseFile = (buffer: Buffer) =>
    page
      .getByLabel('Backup file', { exact: true })
      .setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer });
  await chooseFile(Buffer.from('{}'));
  await expect(page.getByText('This file is not a backup of a base.')).toBeVisible();
  await chooseFile(content);
  await expect(page.getByText('2 tables with 3 records')).toBeVisible();
  await page.getByRole('textbox', { name: 'Name' }).fill('Copy');
  await page.getByRole('button', { name: 'Create base' }).click();
  await expect(page).toHaveURL(/\/app\/tables\//);
  await expect(page).not.toHaveURL(new RegExp(tableId));
  await expect(page.getByRole('button', { name: 'Options for Copy' })).toBeVisible();
  await expectRows(page, [
    ['Website', '100', 'Harbor', '200'],
    ['App', '20', '', '40'],
  ]);
});
