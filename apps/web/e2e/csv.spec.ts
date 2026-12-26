import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { cell, expectRows, openTable, ownAddress, reload } from './support';

test.use(ownAddress());

async function chooseFile(page: Page, name: string, content: string | Buffer) {
  await page.getByRole('button', { name: 'CSV' }).click();
  await page.getByRole('menuitem', { name: 'Import a file' }).click();
  await page.locator('input[type=file]').setInputFiles({
    name,
    mimeType: 'text/csv',
    buffer: Buffer.from(content),
  });
}

async function exportFile(page: Page) {
  await page.getByRole('button', { name: 'CSV' }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('menuitem', { name: 'Export' }).click();
  const file = await download;
  return { name: file.suggestedFilename(), text: await readFile(await file.path(), 'utf8') };
}

test('a CSV file can be imported, undone and exported', async ({ page }) => {
  const table = await openTable(
    page,
    [{ name: 'Status', type: 'SELECT', choices: [{ name: 'Open' }] }],
    [{ Name: 'Old', Status: 'Open' }],
  );
  const csv = [
    'name,Price,Due,Paid,Status,Phone,Junk',
    '"Shah, ""Asha""","1,250.50",31/12/2026,yes,open,09876543210,x',
    'नमस्ते,20,05/06/2026,no,Closed,+91 98765 43210,y',
    "'=1+1,,,,,,z",
  ].join('\r\n');
  await chooseFile(page, 'clients.csv', csv);
  await expect(page.getByLabel('Import name as')).toHaveValue(/^fld_/);
  await expect(page.getByLabel('Import Price as')).toHaveValue('new:NUMBER');
  await expect(page.getByLabel('Import Due as')).toHaveValue('new:DATE');
  await expect(page.getByLabel('Date order of Due')).toHaveValue('true');
  await expect(page.getByLabel('Import Paid as')).toHaveValue('new:CHECKBOX');
  await expect(page.getByLabel('Import Phone as')).toHaveValue('new:TEXT');
  await expect(page.getByText('Adds 1 new choice.')).toBeVisible();

  // Warnings while choosing.
  await page.getByLabel('Import Junk as').selectOption('New number field');
  await expect(page.getByText('3 values do not fit and will be empty.')).toBeVisible();
  await page.getByLabel('Import Junk as').selectOption('Status');
  await expect(page.getByText('Two columns go to “Status”')).toBeVisible();
  await page.getByLabel('Import Junk as').selectOption('Leave out');
  await page.getByRole('button', { name: 'Import 3 records' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.getByText('Imported 3 records.')).toBeVisible();

  const imported = [
    ['Old', 'Open', '', '', 'Not checked', ''],
    ['Shah, "Asha"', 'Open', '1250.5', '2026-12-31', 'Checked', '09876543210'],
    ['नमस्ते', 'Closed', '20', '2026-06-05', 'Not checked', '+91 98765 43210'],
    ['=1+1', '', '', '', 'Not checked', ''],
  ];
  await expectRows(page, imported);
  await reload(page);
  await expectRows(page, imported);
  expect((await table()).fields.map(({ name }) => name)).toEqual([
    'Name',
    'Status',
    'Price',
    'Due',
    'Paid',
    'Phone',
  ]);

  const exported = await exportFile(page);
  expect(exported.name).toBe('Projects.csv');
  expect(exported.text).toBe(
    [
      '\uFEFFName,Status,Price,Due,Paid,Phone',
      'Old,Open,,,FALSE,',
      '"Shah, ""Asha""",Open,1250.5,2026-12-31,TRUE,09876543210',
      'नमस्ते,Closed,20,2026-06-05,FALSE,+91 98765 43210',
      "'=1+1,,,,FALSE,",
      '',
    ].join('\r\n'),
  );

  // The exported file fits the table again, and one undo removes all of it.
  await chooseFile(page, exported.name, exported.text);
  await page.getByRole('button', { name: 'Import 4 records' }).click();
  await expect(page.getByText('8 records')).toBeVisible();
  await expectRows(page, [...imported, ...imported]);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByText('4 records')).toBeVisible();
  await expect(cell(page, 4, 0)).toBeHidden();
});

test('files that cannot be imported are explained', async ({ page }) => {
  await openTable(page);
  await chooseFile(page, 'empty.csv', 'Name,Price\n');
  await expect(page.getByText('This file has no rows below the column names.')).toBeVisible();
  // As saved by older versions of Excel: not UTF-8, with semicolons.
  await page.locator('input[type=file]').setInputFiles({
    name: 'old.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('Name;City\nJosé;Málaga\n', 'latin1'),
  });
  await expect(page.getByText('José')).toBeVisible();

  await page.route('**/records', (route) => route.abort());
  await page.getByRole('button', { name: 'Import 1 record' }).click();
  await expect(page.getByText('Nothing was imported.')).toBeVisible();
  // A second try does not add the field again.
  await page.unroute('**/records');
  await page.getByRole('button', { name: 'Import 1 record' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.getByRole('columnheader')).toHaveText(['', 'Name', 'City', '']);
  await expectRows(page, [['José', 'Málaga']]);
});
