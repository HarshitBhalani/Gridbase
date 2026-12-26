import { expect, test } from '@playwright/test';
import { openTable, ownAddress, PASSWORD, signUp } from './support';

test.use(ownAddress());

test('other sites cannot show the app in a frame', async ({ request }) => {
  const { 'content-security-policy': policy } = (await request.get('/login')).headers();
  expect(policy).toContain("frame-ancestors 'none'");
});

test('an expired login leads to the login page', async ({ page, context }) => {
  await signUp(page);
  await page.getByRole('button', { name: 'New workspace' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill('Agency');
  await page.getByRole('button', { name: 'Create workspace' }).click();
  await expect(page.getByRole('main').getByRole('link', { name: 'Agency' })).toBeVisible();

  await context.clearCookies();
  await page.getByRole('main').getByRole('link', { name: 'Agency' }).click();
  await expect(page).toHaveURL('/login');
});

test('sign up, organise data, log out and back in', async ({ page }) => {
  test.setTimeout(60_000);

  await page.goto('/app');
  await expect(page).toHaveURL('/login');

  await expect(page.getByRole('link', { name: 'Create an account' })).toBeVisible();
  const email = await signUp(page);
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
    else await page.getByRole('main').getByRole('link', { name }).click();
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

  await page.getByRole('button', { name: 'Your account' }).click();
  await page.getByRole('menuitem', { name: 'Log out' }).click();
  await expect(page).toHaveURL('/login');
  await page.goto(baseUrl);
  await expect(page).toHaveURL('/login');

  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('not the password');
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByText('Wrong email or password.')).toBeVisible();
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByRole('main').getByRole('link', { name: 'Agency' })).toBeVisible();
});

test('the tables of a base are one click apart', async ({ page }) => {
  await openTable(page);
  const tabs = page.getByRole('navigation', { name: 'Tables' });
  await tabs.getByRole('button', { name: 'New table' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill('Invoices');
  await page.getByRole('button', { name: 'Create table' }).click();
  await expect(page.getByRole('heading', { name: 'Invoices' })).toBeAttached();
  await expect(tabs.locator('[aria-current=page]')).toHaveText('Invoices');

  await tabs.getByRole('link', { name: 'Projects' }).click();
  await expect(page.getByRole('heading', { name: 'Projects' })).toBeAttached();
  await page.getByRole('link', { name: 'CRM' }).click();
  await expect(page.getByRole('main').getByRole('link', { name: 'Invoices' })).toBeVisible();
});
