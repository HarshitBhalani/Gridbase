import { expect, test, type Page } from '@playwright/test';
import { expectRows, openTable, ownAddress, saved } from './support';

test.use(ownAddress());

async function createView(page: Page, type: 'Kanban' | 'Calendar') {
  await page.getByRole('button', { name: 'Create a view' }).click();
  await page.getByRole('menuitem', { name: type }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill(`My ${type}`);
  await page.getByRole('button', { name: 'Save view' }).click();
  await expect(page.getByRole('link', { name: `My ${type}` })).toHaveAttribute(
    'aria-current',
    'page',
  );
}
const open = (page: Page, name: string) => page.getByRole('button', { name: `Open ${name}` });
const panel = (page: Page) => page.getByRole('dialog');

test('a kanban view moves records between columns', async ({ page }) => {
  await openTable(
    page,
    [
      { name: 'Status', type: 'SELECT', choices: [{ name: 'Open' }, { name: 'Done' }] },
      { name: 'Price', type: 'NUMBER' },
    ],
    [
      { Name: 'Website', Status: 'Open', Price: 100 },
      { Name: 'Shop', Status: 'Open', Price: 250 },
      { Name: 'Logo', Status: 'Done' },
      { Name: 'Idea' },
    ],
  );
  await createView(page, 'Kanban');
  const column = (name: string) => page.getByRole('listitem', { name, exact: true });
  const cards = (name: string) => column(name).getByRole('button', { name: /^Open / });
  await expect(cards('No Status')).toHaveText(['Idea']);
  await expect(cards('Open')).toHaveText(['Website100', 'Shop250']);
  await expect(cards('Done')).toHaveText(['Logo']);

  await open(page, 'Shop').dragTo(column('Done'));
  await expect(cards('Done')).toHaveText(['Shop250', 'Logo']);
  await saved(page);
  await page.keyboard.press('Control+z');
  await expect(cards('Open')).toHaveText(['Website100', 'Shop250']);
  await page.keyboard.press('Control+y');
  await expect(cards('Done')).toHaveText(['Shop250', 'Logo']);

  await page.getByRole('button', { name: 'Add a record to Done' }).click();
  await panel(page).getByLabel('Name').fill('Poster');
  await panel(page).getByLabel('Name').press('Tab');
  await page.keyboard.press('Escape');
  await expect(cards('Done')).toHaveText(['Shop250', 'Logo', 'Poster']);
  await open(page, 'Idea').click();
  await panel(page).getByRole('button', { name: 'Delete record' }).click();
  await expect(cards('No Status')).toHaveCount(0);
  await saved(page);

  // It is the same table, and the view is still there later.
  await page.reload();
  await expect(cards('Done')).toHaveText(['Shop250', 'Logo', 'Poster']);
  await page.getByRole('link', { name: 'All records' }).click();
  await expectRows(page, [
    ['Website', 'Open'],
    ['Shop', 'Done'],
    ['Logo', 'Done'],
    ['Poster', 'Done'],
  ]);
});

test('a calendar shows the records of a month and moves them to other days', async ({ page }) => {
  // The browser and this test agree on the month, also around midnight.
  await page.clock.setFixedTime(new Date(2027, 0, 15, 12));
  await openTable(
    page,
    [{ name: 'Due', type: 'DATE' }],
    [
      { Name: 'Website', Due: '2027-01-05' },
      { Name: 'Shop', Due: '2027-02-10' },
      { Name: 'Someday' },
      ...['A', 'B', 'C', 'D'].map((Name) => ({ Name, Due: '2027-01-20' })),
    ],
  );
  await createView(page, 'Calendar');
  const day = (text: string) =>
    page.getByRole('group', { name: new RegExp(`(^|\\D)${text}(\\D|$)`) });
  await expect(page.getByRole('heading', { name: 'January 2027' })).toBeVisible();
  await expect(day('January 5').getByRole('button', { name: 'Open Website' })).toBeVisible();
  await expect(page.getByText('5 records')).toBeVisible();

  await day('January 20').getByRole('button', { name: '2 more' }).click();
  await expect(panel(page).getByRole('button', { name: /^Open / })).toHaveText([
    'A',
    'B',
    'C',
    'D',
  ]);
  await page.keyboard.press('Escape');

  await open(page, 'Website').dragTo(day('January 12'));
  await expect(day('January 12').getByText('Website')).toBeVisible();
  await day('January 8').hover();
  await day('January 8').getByRole('button', { name: 'Add a record' }).click();
  await expect(panel(page).getByLabel('Due')).toHaveValue('2027-01-08');
  await panel(page).getByLabel('Name').fill('Call');
  await panel(page).getByLabel('Name').press('Tab');
  await page.keyboard.press('Escape');
  await expect(day('January 8').getByText('Call')).toBeVisible();
  await saved(page);

  await page.getByRole('button', { name: 'Next month' }).click();
  await expect(day('February 10').getByText('Shop')).toBeVisible();
  await expect(open(page, 'Website')).toHaveCount(0);
  await page.getByRole('button', { name: 'Today' }).click();
  await expect(day('January 12').getByText('Website')).toBeVisible();
});

test('a view adds the field that it needs', async ({ page }) => {
  await openTable(page, [], [{ Name: 'Website' }]);
  await createView(page, 'Kanban');
  await page.getByRole('button', { name: 'Add the field “Status”' }).click();
  await expect(page.getByRole('listitem')).toHaveCount(4);
  await expect(page.getByRole('listitem', { name: 'No Status' })).toContainText('Website');
  await createView(page, 'Calendar');
  await page.getByRole('button', { name: 'Add the field “Date”' }).click();
  await expect(page.getByRole('button', { name: 'Next month' })).toBeVisible();
});
