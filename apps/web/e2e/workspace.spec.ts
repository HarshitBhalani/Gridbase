import { randomInt, randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';

// Login limits are per address and outlive a test run, so every run gets its own.
test.use({
  extraHTTPHeaders: { 'X-Forwarded-For': `203.0.${randomInt(256)}.${randomInt(1, 255)}` },
});

test('an expired login leads to the login page', async ({ page, context }) => {
  const email = `${randomUUID()}@example.com`;
  await page.goto('/signup');
  await page.getByRole('textbox', { name: 'Name' }).fill('Asha');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('correct horse battery');
  await page.getByRole('button', { name: 'Create account' }).click();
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
