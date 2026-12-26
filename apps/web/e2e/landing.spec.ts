import { expect, test } from '@playwright/test';
import { ownAddress, signUp } from './support';

test.use(ownAddress());

test('the first page shows what Gridbase does and leads to an account', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Log in' })).toBeVisible();

  const answer = page.getByTestId('demo-answer');
  await page.getByRole('textbox', { name: 'Name, row 2' }).fill('A "new" name');
  await expect(answer).toContainText('"Name": "A \\"new\\" name"');
  await page.getByRole('spinbutton', { name: 'Price, row 2' }).fill('');
  await expect(answer).toContainText('"Price": null');
  await page.getByRole('checkbox', { name: 'Paid, row 3' }).click();
  await expect(answer).toContainText('"Paid": true');

  await page.getByRole('link', { name: 'Create an account' }).click();
  await expect(page).toHaveURL('/signup');
});

test('the first page fits a phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/');
  const extra = () => document.documentElement.scrollWidth - document.documentElement.clientWidth;
  expect(await page.evaluate(extra)).toBe(0);
});

test('people who are logged in go to their workspaces', async ({ page }) => {
  await signUp(page);
  await page.goto('/');
  await page.getByRole('link', { name: 'Open workspaces' }).click();
  await expect(page).toHaveURL('/app');
});

test('a server without sign-up says so', async ({ page }) => {
  await page.route('**/api/auth/sign-up/email', (route) =>
    route.fulfill({ status: 400, json: { code: 'EMAIL_PASSWORD_SIGN_UP_DISABLED' } }),
  );
  await page.goto('/signup');
  await page.getByRole('textbox', { name: 'Name' }).fill('Asha');
  await page.getByLabel('Email').fill('asha@example.com');
  await page.getByLabel('Password').fill('correct horse battery');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText('New accounts are closed on this server.')).toBeVisible();
});
