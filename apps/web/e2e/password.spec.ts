import { createServer } from 'node:http';
import { json } from 'node:stream/consumers';
import { expect, test } from '@playwright/test';
import { ownAddress, PASSWORD, signUp } from './support';

test.use(ownAddress());

const NEW_PASSWORD = 'a brand new password';

test('a forgotten password can be replaced with a link', async ({ page, browser }) => {
  const emails: { to: string[]; text: string }[] = [];
  const service = createServer((request, response) => {
    void json(request).then((email) => {
      emails.push(email as (typeof emails)[number]);
      response.writeHead(200).end('{}');
    });
  }).listen(4199);
  await new Promise((resolve) => service.once('listening', resolve));

  const email = await signUp(page);
  // The same person, on another computer.
  const context = await browser.newContext(ownAddress());
  const other = await context.newPage();
  await other.goto('/login');
  await other.getByRole('link', { name: 'Forgot password?' }).click();
  await other.getByLabel('Email').fill(email);
  await other.getByRole('button', { name: 'Get a link' }).click();
  await expect(other.getByRole('heading', { name: 'Look in your inbox' })).toBeVisible();
  await expect.poll(() => emails.length).toBe(1);
  expect(emails[0]!.to).toEqual([email]);
  const link = /^https?:\S+$/m.exec(emails[0]!.text)![0];

  await other.goto(link);
  await other.getByLabel('New password').fill(NEW_PASSWORD);
  await other.getByRole('button', { name: 'Save password' }).click();
  await expect(other.getByText('Your new password is saved')).toBeVisible();
  await page.reload();
  await expect(page).toHaveURL('/login');

  await other.getByRole('link', { name: 'Log in' }).click();
  await other.getByLabel('Email').fill(email);
  await other.getByLabel('Password').fill(PASSWORD);
  await other.getByRole('button', { name: 'Log in' }).click();
  await expect(other.getByText('Wrong email or password.')).toBeVisible();
  await other.getByLabel('Password').fill(NEW_PASSWORD);
  await other.getByRole('button', { name: 'Log in' }).click();
  await expect(other).toHaveURL('/app');

  await page.goto(link);
  await page.getByLabel('New password').fill('yet another password');
  await page.getByRole('button', { name: 'Save password' }).click();
  await expect(page.getByText('This link does not work anymore')).toBeVisible();
  await page.getByRole('link', { name: 'Get a new link' }).click();
  await expect(page.getByRole('heading', { name: 'Forgot your password?' })).toBeVisible();

  await context.close();
  service.close();
});

test('nothing is offered when the server cannot send emails', async ({ page }) => {
  await page.route('**/api/settings', (route) =>
    route.fulfill({ json: { maxFileBytes: null, passwordReset: null } }),
  );
  const settings = page.waitForResponse('**/api/settings');
  await page.goto('/login');
  await settings;
  await expect(page.getByRole('button', { name: 'Log in' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Forgot password?' })).toBeHidden();
  await page.goto('/forgot-password');
  await expect(page.getByText('This server cannot send emails yet.')).toBeVisible();
  await expect(page.getByLabel('Email')).toBeHidden();
});

test('a password never gets into the address of a page', async ({ browser }) => {
  // Without scripts, a page stays as it is before they have loaded.
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto('/login');
  await page.getByLabel('Email').fill('asha@example.com');
  await page.getByLabel('Password').fill(PASSWORD);
  await expect(page.getByRole('button', { name: 'Log in' })).toBeDisabled();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL('/login');
  await context.close();
});
