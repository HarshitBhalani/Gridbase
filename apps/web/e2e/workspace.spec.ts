import { expect, test, type Page } from '@playwright/test';
import { expectRows, openTable, ownAddress, PASSWORD, signUp } from './support';

test.use(ownAddress());

test('other sites cannot show the app in a frame', async ({ request }) => {
  const { 'content-security-policy': policy } = (await request.get('/login')).headers();
  expect(policy).toContain("frame-ancestors 'none'");
});

const bases = (page: Page) => page.getByRole('region', { name: 'Bases' });
const tabs = (page: Page) => page.getByRole('navigation', { name: 'Tables' });

async function rename(page: Page, from: string, to: string) {
  await page.getByRole('button', { name: `Options for ${from}` }).click();
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill(to);
  await page.getByRole('button', { name: 'Rename' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
}

test('an expired login leads to the login page', async ({ page, context }) => {
  await openTable(page);
  await page.goto('/app');
  await expect(bases(page).getByRole('link', { name: 'CRM' })).toBeVisible();

  await context.clearCookies();
  await bases(page).getByRole('link', { name: 'CRM' }).click();
  await expect(page).toHaveURL('/login');
});

test('sign up, organise data, log out and back in', async ({ page }) => {
  test.setTimeout(60_000);

  await page.goto('/app');
  await expect(page).toHaveURL('/login');

  await expect(page.getByRole('link', { name: 'Create an account' })).toBeVisible();
  const email = await signUp(page);
  await expect(page.getByText('No bases yet')).toBeVisible();

  await page.getByRole('button', { name: 'New workspace' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill('Agency');
  await page.getByRole('button', { name: 'Create workspace' }).click();
  await expect(page.getByRole('heading', { name: 'Agency' })).toBeVisible();
  await page.getByRole('button', { name: 'New base' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill('CRM');
  await page.getByRole('button', { name: 'Create base' }).click();

  // A new base has a table to type in.
  await expect(page.getByText('3 records')).toBeVisible();
  await rename(page, 'CRM', 'Sales');
  await rename(page, 'Table 1', 'Customers');
  await page.reload();
  await expect(tabs(page).getByRole('link')).toHaveText(['Customers']);

  await page.getByRole('button', { name: 'Options for Customers' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await page.getByRole('button', { name: 'Delete table' }).click();
  await expect(page.getByText('No tables yet')).toBeVisible();

  const baseUrl = page.url();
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
  await expect(bases(page).getByRole('link', { name: 'Sales' })).toBeVisible();

  await page.getByRole('link', { name: 'Agency' }).click();
  await rename(page, 'Agency', 'Studio');
  await expect(page.getByRole('heading', { name: 'Studio' })).toBeVisible();
  await page.getByRole('button', { name: 'Options for Studio' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await page.getByRole('button', { name: 'Delete workspace' }).click();
  await expect(page.getByText('No bases yet')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Studio' })).toBeHidden();
});

test('a base can start from a template or a CSV file', async ({ page }) => {
  await signUp(page);
  await page.getByRole('button', { name: 'Start with a template' }).click();
  await page.getByText('Inventory', { exact: true }).click();
  await page.getByRole('button', { name: 'Create base' }).click();
  await expect(page.getByText('4 records')).toBeVisible();
  await expectRows(page, [['Desk lamp', 'LA-101', 'Lamps', '42', '$39.50', 'Not checked']]);

  await page.getByRole('link', { name: 'Home' }).click();
  await expect(page.getByRole('link', { name: 'My workspace' })).toBeVisible();
  await page.getByRole('button', { name: 'Import a CSV file' }).click();
  await page.getByRole('button', { name: 'Create base' }).click();
  await page.locator('input[type=file]').setInputFiles({
    name: 'cities.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('Name,Country\nPune,India\n'),
  });
  await page.getByRole('button', { name: 'Import 1 record' }).click();
  await expectRows(page, [['Pune', 'India']]);
});

test('bases can be found, starred and shown as a list', async ({ page }) => {
  await openTable(page);
  await page.getByRole('link', { name: 'Home' }).click();
  await expect(bases(page).getByText('Opened just now')).toBeVisible();
  await page.getByRole('button', { name: 'Star CRM' }).click();
  await page.getByRole('button', { name: 'Show as a list' }).click();
  await expect(bases(page).getByText('Agency')).toBeVisible();
  await page.getByRole('link', { name: 'Starred' }).click();
  await expect(page).toHaveURL('/app/starred');
  await expect(bases(page).getByRole('link', { name: 'CRM' })).toBeVisible();
  // The choices are kept.
  await page.reload();
  await expect(bases(page).getByText('Agency')).toBeVisible();
  await page.getByRole('button', { name: 'Star CRM' }).click();
  await expect(page.getByText('Nothing here yet')).toBeVisible();

  await page.keyboard.press('Control+k');
  await page.keyboard.type('proj');
  await expect(page.getByRole('dialog').getByRole('link')).toHaveText([/Projects/]);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Projects' })).toBeAttached();
  await expect(page.getByRole('dialog')).toBeHidden();
});

test('the tables of a base are one click apart', async ({ page }) => {
  await openTable(page);
  await page.getByRole('button', { name: 'Add a table' }).click();
  await page.getByRole('menuitem', { name: 'New table' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill('Invoices');
  await page.getByRole('button', { name: 'Create table' }).click();
  await expect(page.getByRole('heading', { name: 'Invoices' })).toBeAttached();
  await expect(tabs(page).locator('[aria-current=page]')).toHaveText('Invoices');

  await tabs(page).getByRole('link', { name: 'Projects' }).click();
  await expect(page.getByRole('heading', { name: 'Projects' })).toBeAttached();
  await page.getByRole('link', { name: 'API', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'API', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Data' }).click();
  await expect(tabs(page).getByRole('link')).toHaveText(['Projects', 'Invoices']);
});
