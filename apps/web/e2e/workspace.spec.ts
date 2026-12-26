import { randomInt, randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';

// Login limits are per address and outlive a test run, so every run gets its own.
test.use({
  extraHTTPHeaders: { 'X-Forwarded-For': `203.0.${randomInt(256)}.${randomInt(1, 255)}` },
});

const PASSWORD = 'correct horse battery';

async function signUp(page: Page) {
  const email = `${randomUUID()}@example.com`;
  await page.goto('/signup');
  await page.getByRole('textbox', { name: 'Name' }).fill('Asha');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL('/app');
  return email;
}

test('fields and records can be added, edited and deleted', async ({ page }) => {
  await signUp(page);
  // The page shares its login with page.request.
  const post = async (path: string, name: string) =>
    (await (await page.request.post(`/api/${path}`, { data: { name } })).json()).id as string;
  const workspace = await post('workspaces', 'Agency');
  const base = await post(`workspaces/${workspace}/bases`, 'CRM');
  const table = await post(`bases/${base}/tables`, 'Projects');
  await page.goto(`/app/tables/${table}`);

  async function addField(name: string, type: string, choices: string[] = []) {
    await page.getByRole('button', { name: 'New field' }).click();
    await page.getByRole('textbox', { name: 'Name' }).fill(name);
    await page.getByLabel('Type').selectOption(type);
    for (const [index, choice] of choices.entries()) {
      await page.getByRole('button', { name: 'Add choice' }).click();
      await page.getByLabel(`Choice ${index + 1}`, { exact: true }).fill(choice);
    }
    await page.getByRole('button', { name: 'Create field' }).click();
    await expect(page.getByRole('columnheader', { name })).toBeVisible();
  }
  await addField('Budget', 'Number');
  await addField('Due', 'Date');
  await addField('Paid', 'Checkbox');
  await addField('Status', 'Select', ['Active', 'Closed']);

  await page.getByRole('button', { name: 'New record' }).click();
  await page.getByRole('button', { name: 'New record' }).click();
  await expect(page.getByLabel('Name, row 2')).toBeVisible();
  const saved = () =>
    page.waitForResponse((r) => r.request().method() === 'PATCH' && r.status() === 200);
  const edit = async (action: () => Promise<unknown>) => {
    await Promise.all([saved(), action()]);
  };
  const nameCell = page.getByLabel('Name, row 1');
  await nameCell.fill('Website');
  await edit(() => nameCell.press('Enter'));
  await page.getByLabel('Budget, row 1').fill('1250.5');
  await edit(() => page.getByLabel('Due, row 1').focus());
  await page.getByLabel('Due, row 1').fill('2026-12-31');
  await edit(() => page.getByLabel('Name, row 2').focus());
  // Shown before the server has answered.
  const paid = page.getByLabel('Paid, row 1');
  await page.route('**/records', async (route) => {
    await expect(paid).toBeChecked();
    await route.continue();
  });
  await edit(() => paid.click());
  await page.unroute('**/records');
  await edit(() => page.getByLabel('Status, row 1').selectOption('Active'));

  await nameCell.fill('Undo me');
  await nameCell.press('Escape');
  await expect(nameCell).toHaveValue('Website');

  await page.reload();
  await expect(nameCell).toHaveValue('Website');
  await expect(page.getByLabel('Budget, row 1')).toHaveValue('1250.5');
  await expect(page.getByLabel('Due, row 1')).toHaveValue('2026-12-31');
  await expect(page.getByLabel('Paid, row 1')).toBeChecked();
  await expect(page.getByLabel('Status, row 1').locator('option:checked')).toHaveText('Active');

  // A choice can be renamed without touching the records.
  await page.getByRole('button', { name: 'Options for Status' }).click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  await page.getByLabel('Choice 1', { exact: true }).fill('Live');
  await page.getByRole('button', { name: 'Save field' }).click();
  await expect(page.getByLabel('Status, row 1').locator('option:checked')).toHaveText('Live');

  // A failed save is reported and the saved value comes back.
  await page.route('**/records', (route) =>
    route.request().method() === 'PATCH' ? route.abort() : route.continue(),
  );
  await nameCell.fill('Lost');
  await nameCell.press('Enter');
  await expect(page.getByText('Not saved.')).toBeVisible();
  await expect(nameCell).toHaveValue('Website');

  await page.getByRole('button', { name: 'Delete row 2' }).click();
  await expect(page.getByLabel('Name, row 2')).toBeHidden();
  await page.getByRole('button', { name: 'Options for Budget' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await page.getByRole('button', { name: 'Delete field' }).click();
  await expect(page.getByRole('columnheader', { name: 'Budget' })).toBeHidden();
  await expect(nameCell).toHaveValue('Website');
});

test('an expired login leads to the login page', async ({ page, context }) => {
  await signUp(page);
  await page.getByRole('button', { name: 'New workspace' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill('Agency');
  await page.getByRole('button', { name: 'Create workspace' }).click();
  await expect(page.getByRole('link', { name: 'Agency' })).toBeVisible();

  await context.clearCookies();
  await page.getByRole('link', { name: 'Agency' }).click();
  await expect(page).toHaveURL('/login');
});

test('sign up, organise data, log out and back in', async ({ page }) => {
  test.setTimeout(60_000);
  const email = `${randomUUID()}@example.com`;
  const password = 'correct horse battery';

  await page.goto('/app');
  await expect(page).toHaveURL('/login');

  await page.getByRole('link', { name: 'Create an account' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill('Asha');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL('/app');
  await expect(page.getByText('No workspaces yet')).toBeVisible();

  for (const [kind, name] of [
    ['workspace', 'Agency'],
    ['base', 'CRM'],
    ['table', 'Clients'],
  ]) {
    await page.getByRole('button', { name: `New ${kind}` }).click();
    await page.getByRole('textbox', { name: 'Name' }).fill(name);
    await page.getByRole('button', { name: `Create ${kind}` }).click();
    await expect(page.getByRole('dialog')).toBeHidden();
    if (kind === 'table') await expect(page.getByText(name)).toBeVisible();
    else await page.getByRole('link', { name }).click();
    await expect(
      page.getByRole('heading', { name: kind === 'table' ? 'CRM' : name }),
    ).toBeVisible();
  }

  await page.getByRole('button', { name: 'Options for Clients' }).click();
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill('Customers');
  await page.getByRole('button', { name: 'Rename' }).click();
  await expect(page.getByText('Customers', { exact: true })).toBeVisible();

  const baseUrl = page.url();
  await page.reload();
  await expect(page.getByText('Customers', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Options for Customers' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await page.getByRole('button', { name: 'Delete table' }).click();
  await expect(page.getByText('No tables yet')).toBeVisible();

  await page.getByRole('button', { name: 'Log out' }).click();
  await expect(page).toHaveURL('/login');
  await page.goto(baseUrl);
  await expect(page).toHaveURL('/login');

  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('not the password');
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByText('Wrong email or password.')).toBeVisible();
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByRole('link', { name: 'Agency' })).toBeVisible();
});
