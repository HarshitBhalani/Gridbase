import { expect, test, type Page } from '@playwright/test';
import { cell, openTable, ownAddress, saved } from './support';

test.use(ownAddress());

const projects = [
  { Name: 'Website', Status: 'Open', Price: 100, Due: '2027-01-05' },
  { Name: 'Shop', Status: 'Open', Price: 250, Due: '2027-02-10' },
  { Name: 'Logo', Status: 'Done', Price: 50, Due: '2027-02-20' },
];
const openProjects = (page: Page) =>
  openTable(
    page,
    [
      { name: 'Status', type: 'SELECT', choices: [{ name: 'Open' }, { name: 'Done' }] },
      { name: 'Price', type: 'NUMBER' },
      { name: 'Due', type: 'DATE' },
    ],
    projects,
  );

async function createInterface(page: Page) {
  await page.getByRole('link', { name: 'Interfaces', exact: true }).click();
  await page.getByRole('button', { name: 'Create an interface' }).click();
  await page.getByLabel('Interface name').fill('Client portal');
  await page.getByRole('button', { name: 'Create interface' }).click();
  await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
}

/** The number below a title. */
const numberOf = (page: Page, title: string) =>
  page.getByRole('heading', { name: title, exact: true }).locator('xpath=following-sibling::p');
const settingsOf = (page: Page) => page.getByRole('complementary', { name: 'Settings' });
const edit = (page: Page, title: string) =>
  page.getByRole('button', { name: `Edit ${title}`, exact: true }).click();
const status = (page: Page, text: string | RegExp) =>
  expect(page.getByRole('status').filter({ hasText: text })).toBeVisible();

test('an interface can be built, published, used and shared', async ({ page, browser }) => {
  await openProjects(page);
  await createInterface(page);
  await expect(numberOf(page, 'Total Projects')).toHaveText('3');
  await expect(numberOf(page, 'Open')).toHaveText('2');
  await expect(numberOf(page, 'Total Price')).toHaveText('400');
  await expect(page.getByRole('heading', { name: 'Projects by Status' })).toBeVisible();

  // The settings change what an element shows.
  await edit(page, 'Total Price');
  const settings = settingsOf(page);
  await settings.getByLabel('Show', { exact: true }).selectOption('Largest value');
  await settings.getByLabel('Title').fill('Biggest deal');
  await expect(numberOf(page, 'Biggest deal')).toHaveText('250');
  await edit(page, 'Projects');
  await settings.getByLabel('Due').uncheck();
  await settings.getByLabel('Records can be edited here').check();
  await status(page, 'Not published yet');
  await page.getByRole('button', { name: 'Publish' }).click();
  await status(page, /^Published/);

  // What is changed later stays private until it is published too.
  await edit(page, 'Biggest deal');
  await settings.getByLabel('Title').fill('Secret draft');
  await status(page, 'Unpublished changes');
  const [launched] = await Promise.all([
    page.waitForEvent('popup'),
    page.getByRole('link', { name: 'Launch' }).click(),
  ]);
  await expect(numberOf(launched, 'Biggest deal')).toHaveText('250');
  await expect(launched.getByText('Secret draft')).toBeHidden();

  // Members can change records right there.
  await launched.getByRole('button', { name: 'Open Website' }).click();
  await launched.getByRole('dialog').getByLabel('Price').fill('900');
  await launched.getByRole('button', { name: 'Close' }).click();
  await expect(numberOf(launched, 'Biggest deal')).toHaveText('900');
  // Chrome slows down tabs that are behind another one.
  await launched.close();

  // Everyone else needs the link, and can only read.
  await page.getByRole('button', { name: 'Share' }).click();
  // Not check(), which does not wait for the server.
  const sharing = page.getByRole('switch', { name: 'Anyone with the link can view' });
  await sharing.click();
  await expect(sharing).toBeChecked();
  const link = await page.getByLabel('Public link').inputValue();
  expect(link).toMatch(/\/share\/[0-9a-f]{48}$/);
  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto(link);
  await expect(numberOf(visitor, 'Biggest deal')).toHaveText('900');
  await visitor.getByRole('button', { name: 'Open Website' }).click();
  const record = visitor.getByRole('dialog');
  await expect(record.getByText('900')).toBeVisible();
  await expect(record.getByText('Due')).toBeHidden();
  await expect(record.getByRole('textbox')).toHaveCount(0);

  await sharing.click();
  await expect(page.getByLabel('Public link')).toBeHidden();
  await visitor.reload();
  await expect(visitor.getByText('This link does not work any more')).toBeVisible();
  await visitor.context().close();
});

test('elements can be added, moved, undone and previewed', async ({ page }) => {
  await openProjects(page);
  await createInterface(page);
  const titles = page.getByRole('button', { name: /^Edit / });
  const first = (...names: string[]) =>
    expect(async () => {
      const labels = await titles.evaluateAll((all) => all.map((one) => one.ariaLabel));
      expect(labels.slice(0, names.length)).toEqual(names.map((name) => `Edit ${name}`));
    }).toPass({ timeout: 5000 });
  await first('Total Projects', 'Open', 'Total Price');

  await titles.first().dragTo(page.getByRole('button', { name: 'Edit Total Price' }));
  await first('Open', 'Total Projects', 'Total Price');
  await edit(page, 'Open');
  await settingsOf(page).getByRole('button', { name: 'Move on' }).click();
  await first('Total Projects', 'Open', 'Total Price');
  await page.getByRole('button', { name: 'Undo' }).click();
  await first('Open', 'Total Projects', 'Total Price');
  await page.getByRole('button', { name: 'Redo' }).click();
  await first('Total Projects', 'Open', 'Total Price');

  await page.getByRole('button', { name: 'Edit Open' }).press('Delete');
  await first('Total Projects', 'Total Price');
  await page.getByRole('button', { name: 'Add element' }).click();
  await page.getByRole('menuitem', { name: 'Text' }).click();
  await settingsOf(page).getByLabel('Text').fill('Updated every day');
  await page.getByRole('switch', { name: 'Preview' }).check();
  await expect(titles).toHaveCount(0);
  await expect(settingsOf(page)).toBeHidden();
  await page.getByRole('button', { name: 'Open Shop' }).click();
  await expect(page.getByRole('dialog')).toContainText('250');
  await page.getByRole('button', { name: 'Close' }).click();

  // All of it is still there later.
  await status(page, 'Not published yet');
  await page.reload();
  await first('Total Projects', 'Total Price', 'Projects by Status');
  await expect(page.getByText('Updated every day')).toBeVisible();
});

test('an interface can have several pages', async ({ page }) => {
  await openProjects(page);
  await createInterface(page);
  const sidebar = page.getByRole('navigation', { name: 'Interfaces' });
  await page.getByRole('button', { name: 'Create new…' }).click();
  await page.getByRole('menuitem', { name: 'Page' }).click();
  await page.getByText('List of records').click();
  await page.getByRole('button', { name: 'Create page' }).click();
  await expect(sidebar.getByRole('link')).toHaveText(['Overview', 'Projects']);
  await expect(page.getByRole('heading', { name: 'Projects', level: 1 })).toBeVisible();

  const choose = async (name: string, action: string) => {
    await sidebar.getByRole('button', { name: `Options for ${name}`, exact: true }).click();
    await page.getByRole('menuitem', { name: action, exact: true }).click();
  };
  await choose('Projects', 'Move up');
  await expect(sidebar.getByRole('link')).toHaveText(['Projects', 'Overview']);
  await choose('Overview', 'Duplicate');
  await expect(page.getByRole('heading', { name: 'Overview copy' })).toBeVisible();
  await expect(numberOf(page, 'Total Projects')).toHaveText('3');
  await choose('Overview copy', 'Rename');
  await page.getByRole('textbox', { name: 'Name' }).fill('Numbers');
  await page.getByRole('button', { name: 'Rename' }).click();
  await expect(sidebar.getByRole('link')).toHaveText(['Projects', 'Overview', 'Numbers']);

  await choose('Numbers', 'Delete');
  await page.getByRole('button', { name: 'Delete page' }).click();
  await expect(page.getByRole('heading', { name: 'Projects', level: 1 })).toBeVisible();
  await expect(sidebar.getByRole('link')).toHaveText(['Projects', 'Overview']);
  // Also when it is the first page, which would be opened next.
  await choose('Projects', 'Delete');
  await page.getByRole('button', { name: 'Delete page' }).click();
  await expect(page.getByRole('heading', { name: 'Overview', level: 1 })).toBeVisible();
  await choose('Client portal', 'Delete');
  await page.getByRole('button', { name: 'Delete interface' }).click();
  await expect(page.getByRole('button', { name: 'Create an interface' })).toBeVisible();
});

test('a record can be opened from the data grid', async ({ page }) => {
  await openProjects(page);
  // Menus of the grid are not records.
  await page.getByRole('button', { name: 'Options for Price' }).click();
  await page.getByRole('menuitem', { name: 'Hide field' }).click();
  await expect(page.getByRole('columnheader', { name: 'Price' })).toBeHidden();
  await expect(page.getByRole('dialog')).toBeHidden();
  await page.getByRole('button', { name: 'Reset' }).click();
  await page.getByRole('row').filter({ hasText: 'Shop' }).hover();
  await page.getByRole('button', { name: 'Open record 2' }).click();
  const record = page.getByRole('dialog');
  await record.getByLabel('Price').fill('275');
  await record.getByLabel('Price').press('Enter');
  await record.getByLabel('Status').selectOption('Done');
  await expect(cell(page, 1, 2)).toHaveText('275');
  await record.getByRole('button', { name: 'Next record' }).click();
  await expect(record.getByLabel('Name')).toHaveValue('Logo');
  await page.keyboard.press('Escape');
  await expect(record).toBeHidden();
  await saved(page);

  // The keyboard goes on where the panel was, and its changes can be undone as well.
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Space');
  await expect(record.getByLabel('Price')).toHaveValue('275');
  await page.keyboard.press('Escape');
  // The focus is back in the grid a few milliseconds later.
  await expect(record).toBeHidden();
  await page.keyboard.press('Control+z');
  await expect(cell(page, 1, 1)).toHaveText('Open');
});
