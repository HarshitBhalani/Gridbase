import { expect, test } from '@playwright/test';
import { openTable, ownAddress } from './support';

test.use({ ...ownAddress(), permissions: ['clipboard-read', 'clipboard-write'] });

test('an API key can be created, used, watched and revoked', async ({ page, playwright }) => {
  const table = await openTable(page, [], [{ Name: 'Website' }]);
  const { id, baseId } = await table();
  await page.getByRole('link', { name: 'Back to base' }).click();
  await page.getByRole('link', { name: 'API', exact: true }).click();
  await expect(page.getByText('No keys yet')).toBeVisible();

  await page.getByRole('button', { name: 'New API key' }).click();
  await page.getByLabel('Name').fill('Shop');
  await page.getByLabel('Access').selectOption('Read and write');
  await page.getByRole('button', { name: 'Create key' }).click();
  await page.getByRole('button', { name: 'Copy API key' }).click();
  const key = await page.evaluate(() => navigator.clipboard.readText());
  expect(key).toMatch(/^gbk_[0-9a-f]{64}$/);
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByText('Not used yet')).toBeVisible();
  await expect(page.getByText(key)).toBeHidden();

  // Another program: no cookies, only the key.
  const program = await playwright.request.newContext({
    baseURL: 'http://localhost:3000',
    extraHTTPHeaders: { Authorization: `Bearer ${key}` },
  });
  const records = `/api/v1/bases/${baseId}/tables/${id}/records`;
  const list = await (await program.get(records)).json();
  expect(list.records).toMatchObject([{ values: { Name: 'Website' } }]);
  const data = { records: [{ values: { Name: 'From the API' } }] };
  expect((await program.post(records, { data })).status()).toBe(201);

  await expect(async () => {
    await page.getByRole('button', { name: 'Refresh' }).click();
    await expect(page.getByRole('row', { name: 'POST' })).toContainText('201', { timeout: 500 });
  }).toPass();
  await expect(page.getByText('used 2 of 10,000 requests')).toBeVisible();

  await page.getByRole('button', { name: 'Revoke Shop' }).click();
  await page.getByRole('button', { name: 'Revoke key' }).click();
  await expect(page.getByText('Revoked')).toBeVisible();
  expect((await program.get(records)).status()).toBe(401);
  await program.dispose();

  await page.goto(`/app/tables/${id}`);
  await expect(page.getByRole('gridcell', { name: 'From the API' })).toBeVisible();
});

test('the API reference works in the browser', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  await page.goto('/api/v1/docs');
  await expect(page.getByRole('heading', { name: 'Gridbase API' })).toBeVisible();
  await page.getByText('Search, filter and sort records').click();
  await expect(page.getByRole('button', { name: 'Try it out' })).toBeVisible();
  expect(errors).toEqual([]);
});
