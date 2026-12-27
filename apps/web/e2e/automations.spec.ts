import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { text } from 'node:stream/consumers';
import { expect, test } from '@playwright/test';
import { cell, openTable, ownAddress, saved } from './support';

test.use(ownAddress());

/** The names and types in some JSON, without its values. */
function shapeOf(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(shapeOf);
  if (typeof value !== 'object' || value === null) return typeof value;
  return Object.fromEntries(Object.entries(value).map(([key, part]) => [key, shapeOf(part)]));
}

test('an automation can be set up, tested, turned on and off', async ({ page }) => {
  const received: { type: string; test: boolean; data: { records: { values: object }[] } }[] = [];
  const receiver = createServer((request, response) => {
    void text(request).then((body) => {
      received.push(JSON.parse(body));
      response.writeHead(204).end();
    });
  }).listen(0, '127.0.0.1');
  await new Promise((resolve) => receiver.once('listening', resolve));
  const url = `http://127.0.0.1:${(receiver.address() as AddressInfo).port}/orders`;

  const table = await openTable(
    page,
    [{ name: 'Status', type: 'SELECT', choices: [{ name: 'Open' }, { name: 'Paid' }] }],
    [{ Name: 'Chair', Status: 'Paid' }, { Name: 'Table' }],
  );
  const { id } = await table();
  await page.getByRole('link', { name: 'Automations' }).click();
  await page.getByRole('button', { name: 'Create an automation' }).click();
  await page.getByLabel('Name of the automation').fill('Tell the shop');
  await page.getByRole('button', { name: 'Create automation' }).click();
  await expect(page.getByRole('heading', { name: 'Tell the shop' })).toBeVisible();

  // It does not know yet where to send records.
  const power = page.getByRole('switch', { name: 'This automation is' });
  await power.click();
  await expect(page.getByText('Enter the address to send records to')).toBeVisible();
  await expect(power).not.toBeChecked();

  await page.getByLabel('When').selectOption('a record is changed');
  await page.getByRole('checkbox', { name: 'Status' }).check();
  await page.getByLabel('Address').fill(url);
  await page.getByRole('button', { name: 'Add condition' }).click();
  await page.getByLabel('Field 1').selectOption('Status');
  // Without its value, the condition would let every record through.
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('A condition is not complete.')).toBeVisible();
  await page.getByLabel('Value 1').selectOption('Paid');
  await page.getByRole('button', { name: 'Save and send a test' }).click();
  const runs = page.getByRole('region', { name: 'Runs' }).getByRole('listitem');
  await expect(runs.first()).toContainText('Sent. The answer was 204');
  expect(received).toMatchObject([
    { type: 'record.changed', test: true, data: { records: [{ values: { Name: 'Chair' } }] } },
  ]);
  await page.getByText('What is sent').click();
  const example = await page.getByLabel('Example of a request').textContent();
  expect(shapeOf(JSON.parse(example!))).toEqual(shapeOf(received[0]));

  await page.reload();
  await expect(page.getByLabel('Address')).toHaveValue(url);
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();
  await power.click();
  await expect(power).toBeChecked();

  await page.goto(`/app/tables/${id}`);
  await cell(page, 1, 0).click();
  await page.keyboard.type('Desk');
  await page.keyboard.press('Enter');
  await saved(page);
  await cell(page, 1, 1).dblclick();
  await page.getByRole('combobox', { name: 'Status, row 2' }).selectOption('Paid');
  await page.keyboard.press('Tab');
  await expect.poll(() => received.length).toBe(2);
  expect(received[1]).toMatchObject({
    test: false,
    data: { records: [{ values: { Name: 'Desk', Status: 'Paid' } }] },
  });

  await page.getByRole('link', { name: 'Automations' }).click();
  await expect(runs).toHaveCount(2);
  await expect(page.getByText('has been deleted')).toBeHidden();
  const status = (await table()).fields.find(({ name }) => name === 'Status')!;
  await page.request.delete(`/api/fields/${status.id}`);
  await page.reload();
  await expect(
    page.getByText('A field or choice that was used here has been deleted'),
  ).toBeVisible();
  await power.click();
  await expect(power).not.toBeChecked();
  await expect(page.getByRole('link', { name: 'Tell the shop Off' })).toBeVisible();

  await page.getByRole('button', { name: 'Options for Tell the shop' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await page.getByRole('button', { name: 'Delete automation' }).click();
  await expect(page.getByText('Tell your other programs what happens')).toBeVisible();
  receiver.close();
});
