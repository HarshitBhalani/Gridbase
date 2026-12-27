import { expect, test } from '@playwright/test';
import { expectRows, openTable, ownAddress } from './support';

test.use(ownAddress());

test('a form can be built, filled in by anyone, and closed', async ({ page, browser }) => {
  const table = await openTable(page, [
    { name: 'Status', type: 'SELECT', choices: [{ name: 'New' }, { name: 'Old' }] },
    { name: 'Budget', type: 'NUMBER' },
    { name: 'Internal note', type: 'TEXT' },
    { name: 'Newsletter', type: 'CHECKBOX' },
  ]);
  const { id } = await table();
  await page.getByRole('link', { name: 'Forms', exact: true }).click();
  await page.getByRole('button', { name: 'Create a form' }).click();
  await page.getByLabel('Name of the form').fill('Ask us anything');
  await page.getByRole('button', { name: 'Create form' }).click();

  const questions = page.getByRole('list', { name: 'Questions' }).getByRole('listitem');
  await expect(questions).toHaveCount(5);
  await page.getByLabel('Description').fill('We answer within a day.');
  await page.getByLabel('Question for Name').fill('What is your name?');
  await page.getByLabel('Help for Budget').fill('In euros');
  await page.getByRole('button', { name: 'Do not ask for Internal note' }).click();
  await page.getByRole('button', { name: 'Move Budget up' }).click();
  await expect(questions).toHaveCount(4);
  await expect(questions.nth(1)).toContainText('Budget');
  await page.getByRole('switch', { name: 'Preview' }).check();
  await expect(page.getByLabel('What is your name?')).toBeVisible();
  await expect(page.getByText('In euros')).toBeVisible();
  await page.getByRole('switch', { name: 'Preview' }).uncheck();
  await expect(page.getByRole('status').filter({ hasText: 'Closed' })).toBeVisible();

  await page.getByRole('button', { name: 'Share' }).click();
  const sharing = page.getByRole('switch', { name: 'Anyone with the link can answer' });
  await sharing.click();
  await expect(sharing).toBeChecked();
  const link = await page.getByLabel('Public link').inputValue();

  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto(link);
  await expect(visitor.getByRole('heading', { name: 'Ask us anything' })).toBeVisible();
  await expect(visitor.getByText('Internal note')).toHaveCount(0);
  await visitor.getByLabel('What is your name?').fill('Asha');
  await visitor.getByLabel('Budget').fill('1250.5');
  await visitor.getByLabel('Status').selectOption('New');
  await visitor.getByLabel('Newsletter').check();
  await visitor.getByRole('button', { name: 'Send' }).click();
  await expect(visitor.getByText('Thank you.')).toBeVisible();
  await visitor.getByRole('button', { name: 'Send another answer' }).click();
  // The browser itself asks for what is missing.
  await visitor.getByRole('button', { name: 'Send' }).click();
  await expect(visitor.getByLabel('What is your name?')).toBeFocused();
  await visitor.getByLabel('What is your name?').fill('Ravi');
  await visitor.getByRole('button', { name: 'Send' }).click();
  await expect(visitor.getByText('Thank you.')).toBeVisible();

  await sharing.click();
  await expect(page.getByLabel('Public link')).toBeHidden();
  await visitor.reload();
  await expect(visitor.getByText('This form is closed')).toBeVisible();
  await visitor.context().close();

  await page.goto(`/app/tables/${id}`);
  await expectRows(page, [
    ['Asha', 'New', '1250.5', '', 'Checked'],
    ['Ravi', '', '', '', 'Not checked'],
  ]);

  await page.getByRole('link', { name: 'Forms', exact: true }).click();
  await expect(page.getByLabel('Description')).toHaveValue('We answer within a day.');
  await page.getByRole('button', { name: 'Options for Ask us anything' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await page.getByRole('button', { name: 'Delete form' }).click();
  await expect(page.getByRole('button', { name: 'Create a form' })).toBeVisible();
  await expect(page.getByText('Let others fill your tables')).toBeVisible();
});
