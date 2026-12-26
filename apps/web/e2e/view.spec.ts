import { expect, test, type Page } from '@playwright/test';
import { cell, expectRows, openTable, ownAddress, reload, saved } from './support';

test.use(ownAddress());

const search = (page: Page) => page.getByRole('searchbox', { name: 'Search records' });
const names = (page: Page) => page.locator('[role=gridcell][data-col="0"]');

const openOrders = (page: Page) =>
  openTable(
    page,
    [
      { name: 'Price', type: 'NUMBER' },
      { name: 'Status', type: 'SELECT', choices: [{ name: 'Open' }, { name: 'Closed' }] },
    ],
    [
      { Name: 'Item 10', Price: 20, Status: 'Closed' },
      { Name: 'item 2', Price: 5, Status: 'Open' },
      { Name: 'Zebra', Price: 300, Status: 'Open' },
      { Name: 'Apple', Price: 40 },
    ],
  );

test('records can be searched, filtered and sorted', async ({ page }) => {
  await openOrders(page);
  await expect(page.getByText('4 records')).toBeVisible();

  // Ctrl+F in the grid goes to the search field.
  await cell(page, 0, 0).click();
  await page.keyboard.press('Control+f');
  await expect(search(page)).toBeFocused();
  await page.keyboard.type('ITEM');
  await expect(names(page)).toHaveText(['Item 10', 'item 2']);
  await expect(page.getByText('2 records')).toBeVisible();
  await search(page).fill('nothing');
  await expect(page.getByText('No records match the search and filter.')).toBeVisible();
  await search(page).fill('');
  await expect(names(page)).toHaveCount(4);

  await page.getByRole('button', { name: 'Filter' }).click();
  await page.getByRole('button', { name: 'Add condition' }).click();
  await page.getByLabel('Field 1', { exact: true }).selectOption('Price');
  await page.getByLabel('Condition 1', { exact: true }).selectOption('is at least');
  await page.getByLabel('Value 1', { exact: true }).fill('abc');
  await expect(page.getByLabel('Value 1', { exact: true })).toHaveAttribute('aria-invalid', 'true');
  await page.getByLabel('Value 1', { exact: true }).fill('20');
  await expect(names(page)).toHaveText(['Item 10', 'Zebra', 'Apple']);
  await page.getByRole('button', { name: 'Add condition' }).click();
  await page.getByLabel('Field 2', { exact: true }).selectOption('Status');
  await page.getByLabel('Value 2', { exact: true }).selectOption('Open');
  await expect(names(page)).toHaveText(['Zebra']);
  await page.getByLabel('Records match').selectOption('any condition');
  await expect(names(page)).toHaveCount(4);
  await page.getByLabel('Records match').selectOption('all conditions');
  await page.getByRole('button', { name: 'Remove condition 1' }).click();
  await expect(names(page)).toHaveText(['item 2', 'Zebra']);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Filter (1)' })).toBeVisible();

  await page.getByRole('button', { name: 'Options for Name' }).click();
  await page.getByRole('menuitem', { name: 'Sort descending' }).click();
  await expect(names(page)).toHaveText(['Zebra', 'item 2']);
  await expect(page.getByRole('columnheader', { name: 'Name' })).toHaveAttribute(
    'aria-sort',
    'descending',
  );

  // Deleting the filtered field also ends its filter.
  await page.getByRole('button', { name: 'Options for Status' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await page.getByRole('button', { name: 'Delete field' }).click();
  await expect(names(page)).toHaveText(['Zebra', 'Item 10', 'item 2', 'Apple']);
  await page.getByRole('button', { name: 'Sort (1)' }).click();
  await page.getByLabel('Direction 1', { exact: true }).selectOption('Ascending');
  await expect(names(page)).toHaveText(['Apple', 'item 2', 'Item 10', 'Zebra']);
});

test('changes in a filtered and sorted table reach the right records', async ({ page }) => {
  await openOrders(page);
  await search(page).fill('item');
  await page.getByRole('button', { name: 'Options for Price' }).click();
  await page.getByRole('menuitem', { name: 'Sort ascending' }).click();
  await expectRows(page, [
    ['item 2', '5'],
    ['Item 10', '20'],
  ]);

  // An edited record stays where it is, even when it no longer matches.
  await cell(page, 0, 0).click();
  await page.keyboard.type('Renamed');
  await page.keyboard.press('Enter');
  await saved(page);
  await expect(names(page)).toHaveText(['Renamed', 'Item 10']);
  await page.getByRole('button', { name: 'New record' }).click();
  await expect(page.getByText('3 records')).toBeVisible();
  await page.getByRole('button', { name: 'Delete record' }).click();
  await expect(page.getByText('2 records')).toBeVisible();
  await saved(page);

  await search(page).fill('zebra');
  await expect(names(page)).toHaveText(['Zebra']);
  // Undo also works for records that are not on screen.
  for (let step = 0; step < 3; step++) await page.getByRole('button', { name: 'Undo' }).click();
  await search(page).fill('item');
  await expect(names(page)).toHaveText(['item 2', 'Item 10']);
  await reload(page);
  await expect(names(page)).toHaveText(['Item 10', 'item 2', 'Zebra', 'Apple']);
});

test('typing in a cell while new results load does not hit another record', async ({ page }) => {
  await openOrders(page);
  let hold = true;
  const answers: (() => void)[] = [];
  await page.route('**/records/query', async (route) => {
    if (hold) await new Promise<void>((resolve) => answers.push(resolve));
    await route.continue();
  });
  await search(page).fill('zebra');
  await expect.poll(() => answers.length).toBe(1);
  await cell(page, 0, 1).click();
  await page.keyboard.type('77');
  hold = false;
  const loaded = page.waitForResponse('**/records/query');
  answers.forEach((answer) => answer());
  await loaded;
  // The records on screen wait until the cell is done.
  await expect(names(page)).toHaveCount(4);
  await page.keyboard.press('Enter');
  await expect(names(page)).toHaveText(['Zebra']);
  await expect(cell(page, 0, 1)).toHaveText('300');
  await reload(page);
  await expectRows(page, [
    ['Item 10', '77'],
    ['item 2', '5'],
  ]);
});

test('views can be saved, opened again, changed and deleted', async ({ page }) => {
  await openOrders(page);
  const views = page.getByRole('navigation', { name: 'Views' });
  await expect(page.getByRole('button', { name: 'Save as new view' })).toBeHidden();
  await page.getByRole('button', { name: 'Options for Price' }).click();
  await page.getByRole('menuitem', { name: 'Sort descending' }).click();
  await search(page).fill('e');
  await expect(names(page)).toHaveText(['Zebra', 'Apple', 'Item 10', 'item 2']);
  await page.getByRole('button', { name: 'Save as new view' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill('By price');
  await page.getByRole('button', { name: 'Save view' }).click();
  await expect(views.getByRole('link', { name: 'By price' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(page.getByRole('button', { name: 'Save as new view' })).toBeHidden();

  // The view is part of the address.
  await reload(page);
  await expect(names(page)).toHaveText(['Zebra', 'Apple', 'Item 10', 'item 2']);
  await expect(search(page)).toHaveValue('e');

  await search(page).fill('item');
  await expect(names(page)).toHaveText(['Item 10', 'item 2']);
  await page.getByRole('button', { name: 'Reset' }).click();
  await expect(names(page)).toHaveCount(4);
  await search(page).fill('item');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('button', { name: 'Save changes' })).toBeHidden();

  await views.getByRole('link', { name: 'All records' }).click();
  await expect(names(page)).toHaveText(['Item 10', 'item 2', 'Zebra', 'Apple']);
  await views.getByRole('link', { name: 'By price' }).click();
  await expect(names(page)).toHaveText(['Item 10', 'item 2']);

  await views.getByRole('button', { name: 'Options for By price' }).click();
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill('Items');
  await page.getByRole('button', { name: 'Rename' }).click();
  await views.getByRole('button', { name: 'Options for Items' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await page.getByRole('button', { name: 'Delete view' }).click();
  await expect(views.getByRole('link')).toHaveText(['All records']);
  await expect(names(page)).toHaveCount(4);
  await reload(page);
  await expect(names(page)).toHaveText(['Item 10', 'item 2', 'Zebra', 'Apple']);
});

test('fields can be hidden, and records grouped, coloured and made taller', async ({ page }) => {
  await openOrders(page);
  const header = page.getByRole('columnheader');
  const heading = (text: string) => page.getByRole('row', { name: text, exact: true });
  const top = async (row: number) => (await cell(page, row, 0).boundingBox())!.y;
  await page.getByRole('button', { name: 'Options for Price' }).click();
  await page.getByRole('menuitem', { name: 'Hide field' }).click();
  await expect(header).toHaveText(['', 'Name', 'Status', '']);

  await page.getByRole('button', { name: 'Options for Status' }).click();
  await page.getByRole('menuitem', { name: 'Group by this field' }).click();
  // Choices are sorted by their place in the field. Records without one come last.
  await expect(names(page)).toHaveText(['item 2', 'Zebra', 'Item 10', 'Apple']);
  for (const text of ['Status Open', 'Status Closed', 'Status (Empty)']) {
    await expect(heading(text)).toBeVisible();
  }
  await page.getByRole('button', { name: 'Row height' }).click();
  await page.getByRole('radio', { name: 'tall' }).check();
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await top(1)) - (await top(0))).toBe(96);
  // One more heading in between.
  expect((await top(2)) - (await top(1))).toBe(96 + 44);

  // The arrow keys go over headings, and typing reaches the right record.
  await cell(page, 0, 0).click();
  for (let step = 0; step < 3; step++) await page.keyboard.press('ArrowDown');
  await page.keyboard.type('Pear');
  await page.keyboard.press('Enter');
  await saved(page);
  await expect(names(page)).toHaveText(['item 2', 'Zebra', 'Item 10', 'Pear']);

  await page.getByRole('button', { name: 'Color' }).click();
  await page.getByLabel('Color records by').selectOption('Status');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Save as new view' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill('Board');
  await page.getByRole('button', { name: 'Save view' }).click();
  await expect(page.getByRole('link', { name: 'Board' })).toHaveAttribute('aria-current', 'page');

  await reload(page);
  await expect(header).toHaveText(['', 'Name', 'Status', '']);
  await expect(names(page)).toHaveText(['item 2', 'Zebra', 'Item 10', 'Pear']);
  for (const name of ['Hide fields (1)', 'Group (1)', 'Color (1)']) {
    await expect(page.getByRole('button', { name })).toBeVisible();
  }
  await page.getByRole('button', { name: 'Hide fields (1)' }).click();
  await page.getByRole('checkbox', { name: 'Price' }).check();
  await expect(header).toHaveText(['', 'Name', 'Price', 'Status', '']);
  await page.keyboard.press('Escape');
  await page.getByRole('link', { name: 'All records' }).click();
  await expect(names(page)).toHaveText(['Item 10', 'item 2', 'Zebra', 'Pear']);
});
