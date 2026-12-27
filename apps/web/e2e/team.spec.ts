import { expect, test } from '@playwright/test';
import { openTable, ownAddress, PASSWORD, signUp } from './support';

test.use({ ...ownAddress(), permissions: ['clipboard-read', 'clipboard-write'] });

test('people can be invited to a workspace and leave it', async ({ page, browser }) => {
  await openTable(page);
  await page.getByRole('link', { name: 'Home' }).click();
  await page.getByRole('link', { name: 'Agency', exact: true }).click();
  await page.getByRole('button', { name: 'Team' }).click();
  const members = page.getByRole('list', { name: 'Members' }).getByRole('listitem');
  await expect(members).toHaveCount(1);
  await page.getByLabel('Join as').selectOption('Creator');
  await page.getByRole('button', { name: 'Create an invite link' }).click();
  const link = await page.getByLabel('Invite link').inputValue();

  // Someone with an account, but not logged in.
  const guest = await (await browser.newContext()).newPage();
  const email = await signUp(guest);
  await guest.context().clearCookies();
  await guest.goto(link);
  await expect(guest).toHaveURL(/\/login\?next=/);
  // The way back is not lost on the page for new accounts.
  await guest.getByRole('link', { name: 'Create an account' }).click();
  await expect(guest).toHaveURL(/\/signup\?next=/);
  await guest.getByRole('link', { name: 'Log in' }).click();
  await expect(guest).toHaveURL(/\/login\?next=/);
  await guest.getByLabel('Email').fill(email);
  await guest.getByLabel('Password').fill(PASSWORD);
  await guest.getByRole('button', { name: 'Log in' }).click();
  await expect(guest.getByRole('heading', { name: 'Join “Agency”' })).toBeVisible();
  await expect(guest.getByText('Your role will be “Creator”')).toBeVisible();
  await guest.getByRole('button', { name: 'Join workspace' }).click();
  await expect(guest.getByRole('heading', { name: 'Agency' })).toBeVisible();
  await expect(guest.getByRole('link', { name: 'CRM' })).toBeVisible();

  await guest.getByRole('button', { name: 'Team' }).click();
  await expect(guest.getByText(email)).toBeVisible();
  await expect(guest.getByRole('button', { name: 'Create an invite link' })).toHaveCount(0);
  await guest.getByRole('button', { name: 'Leave' }).click();
  await guest.getByRole('button', { name: 'Leave this workspace' }).click();
  await expect(guest).toHaveURL('/app');
  await expect(guest.getByText('No bases yet')).toBeVisible();

  await page.getByRole('button', { name: 'End the link' }).click();
  await expect(page.getByLabel('Invite link')).toBeHidden();
  await guest.goto(link);
  await expect(guest.getByText('This invitation is no longer valid')).toBeVisible();
  await guest.context().close();
});

test('a login cannot lead to another site', async ({ page }) => {
  const email = await signUp(page);
  await page.context().clearCookies();
  await page.goto('/login?next=https://example.com/app/join/abc');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page).toHaveURL('/app');
});
