import { expect, test } from '@playwright/test';
import { cell, expectRows, openTable, ownAddress, saved, signUp } from './support';

test.use(ownAddress());

test('a viewer can only look, until an owner makes them an editor', async ({ page, browser }) => {
  const detail = await openTable(page, [], [{ Name: 'Website' }]);
  const { id: tableId, baseId } = await detail();
  const tableUrl = page.url();
  await page.request.post('/api/forms', { data: { name: 'Contact', tableId } });
  await page.getByRole('button', { name: 'Team' }).click();
  await page.getByLabel('Join as').selectOption('Viewer');
  await page.getByRole('button', { name: 'Create an invite link' }).click();
  const link = await page.getByLabel('Invite link').inputValue();

  const context = await browser.newContext(ownAddress());
  const guest = await context.newPage();
  await signUp(guest);
  await guest.goto(link);
  await expect(guest.getByText('Your role will be “Viewer”')).toBeVisible();
  await guest.getByRole('button', { name: 'Join workspace' }).click();
  await expect(guest.getByRole('link', { name: 'CRM' })).toBeVisible();
  await expect(guest.getByRole('button', { name: 'New base' })).toBeHidden();
  await expect(guest.getByRole('button', { name: 'Options for CRM' })).toBeHidden();

  await guest.goto(tableUrl);
  await expectRows(guest, [['Website']]);
  await expect(guest.getByRole('button', { name: 'Add a table' })).toBeHidden();
  await expect(guest.getByRole('button', { name: 'Options for Projects' })).toBeHidden();
  await cell(guest, 0, 0).click();
  await guest.keyboard.type('Changed');
  await guest.keyboard.press('Enter');
  await expectRows(guest, [['Website']]);

  await guest.goto(`/app/bases/${baseId}/forms`);
  const forms = guest.getByRole('list', { name: 'Forms' });
  await expect(forms.getByText('Contact')).toBeVisible();
  await expect(forms.getByText('Closed')).toBeVisible();
  await guest.goto(`/app/bases/${baseId}/api`);
  await expect(guest.getByText('Only an owner of the workspace can make one.')).toBeVisible();

  // The guest joined after the list was loaded.
  await page.reload();
  await page.getByRole('button', { name: 'Team' }).click();
  const role = page.getByRole('list', { name: 'Members' }).getByRole('combobox').nth(1);
  await expect(role).toHaveValue('VIEWER');
  await role.selectOption('Editor');
  await expect(role).toBeEnabled();
  await expect(role).toHaveValue('EDITOR');

  await guest.goto(tableUrl);
  await expectRows(guest, [['Website']]);
  await cell(guest, 0, 0).click();
  await guest.keyboard.type('Changed');
  await guest.keyboard.press('Enter');
  await expectRows(guest, [['Changed']]);
  await saved(guest);
  await expect(guest.getByRole('button', { name: 'Add a table' })).toBeHidden();
  await context.close();
});
