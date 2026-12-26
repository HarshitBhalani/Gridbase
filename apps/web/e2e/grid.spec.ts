import type { FieldType, TableDetail } from '@gridbase/shared';
import { expect, test, type Page } from '@playwright/test';
import { ownAddress, signUp } from './support';

test.use({ ...ownAddress(), permissions: ['clipboard-read', 'clipboard-write'] });

const cell = (page: Page, row: number, col: number) =>
  page.locator(`[role=gridcell][data-row="${row}"][data-col="${col}"]`);

/** The visible text of the first rows. A ticked checkbox reads "Checked". */
async function expectRows(page: Page, rows: string[][]) {
  for (const [row, texts] of rows.entries()) {
    for (const [col, text] of texts.entries()) {
      const target = cell(page, row, col);
      if (text.endsWith('hecked')) {
        await expect(target.getByRole('img')).toHaveAccessibleName(text);
      } else await expect(target).toHaveText(text, { useInnerText: false });
    }
  }
}

const saved = (page: Page) => expect(page.getByText('Saving…')).toBeHidden();

async function reload(page: Page) {
  await saved(page);
  await page.reload();
  await expect(page.getByRole('grid')).toBeVisible();
}

/** Opens a new table with a "Name" field and the given others. */
async function openTable(
  page: Page,
  fields: { name: string; type: FieldType; choices?: { name: string }[] }[] = [],
  rows = 0,
) {
  await signUp(page);
  // The page shares its login with page.request.
  const post = async (path: string, data: object) => {
    const response = await page.request.post(`/api/${path}`, { data });
    expect(response.status()).toBe(201);
    return response.json();
  };
  const workspace = await post('workspaces', { name: 'Agency' });
  const base = await post(`workspaces/${workspace.id}/bases`, { name: 'CRM' });
  const table = await post(`bases/${base.id}/tables`, { name: 'Projects' });
  for (const field of fields) await post(`tables/${table.id}/fields`, field);
  if (rows > 0) {
    await post(`tables/${table.id}/records`, {
      records: Array.from({ length: rows }, () => ({ values: {} })),
    });
  }
  await page.goto(`/app/tables/${table.id}`);
  await expect(page.getByRole('grid')).toBeVisible();
  return async (): Promise<TableDetail> =>
    (await page.request.get(`/api/tables/${table.id}`)).json();
}

test('every field type can be filled in with the keyboard', async ({ page }) => {
  await openTable(page);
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
    await expect(page.getByRole('dialog')).toBeHidden();
  }
  await addField('Budget', 'Number');
  await addField('Due', 'Date');
  await addField('Paid', 'Checkbox');
  await addField('Status', 'Select', ['Active', 'Closed']);

  await page.getByRole('button', { name: 'New record' }).click();
  await expect(cell(page, 0, 0)).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Name, row 1: empty' })).toBeFocused();
  await page.keyboard.type('Website');
  await page.keyboard.press('Tab');
  await page.keyboard.type('1,250.5');
  await page.keyboard.press('Tab');
  await page.keyboard.type('2026-12-31');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Space');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await page.getByRole('combobox', { name: 'Status, row 1' }).selectOption('Active');
  const row = ['Website', '1250.5', '2026-12-31', 'Checked', 'Active'];
  await expectRows(page, [row]);
  await reload(page);
  await expectRows(page, [row]);

  // The date picker, opened with a double click.
  await cell(page, 0, 2).dblclick();
  await page.locator('input[type=date]').fill('2027-01-15');
  await cell(page, 0, 0).click();
  await expect(cell(page, 0, 2)).toHaveText('2027-01-15');

  // Escape keeps the old value, and so does a value that does not fit.
  await cell(page, 0, 1).click();
  await page.keyboard.type('99');
  await page.keyboard.press('Escape');
  await page.keyboard.type('many');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Not changed. Budget needs a number')).toBeVisible();
  await expect(cell(page, 0, 1)).toHaveText('1250.5');

  // Input methods insert text without key presses.
  await cell(page, 0, 0).click();
  await page.keyboard.insertText('नमस्ते');
  await page.keyboard.press('Enter');
  await expect(cell(page, 0, 0)).toHaveText('नमस्ते');

  // Renaming a choice shows up in the records that use it.
  await page.getByRole('button', { name: 'Options for Status' }).click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  await page.getByLabel('Choice 1', { exact: true }).fill('Live');
  await page.getByRole('button', { name: 'Save field' }).click();
  await expect(cell(page, 0, 4)).toHaveText('Live');
});

test('copy, paste, undo and redo', async ({ page }) => {
  await openTable(
    page,
    [
      { name: 'Budget', type: 'NUMBER' },
      { name: 'Paid', type: 'CHECKBOX' },
    ],
    2,
  );
  // Three rows into two: the third becomes a new record.
  await page.evaluate(() =>
    navigator.clipboard.writeText('A\t1,000\tyes\r\n"two\nlines"\tlots\tno\r\nC\t3\tTRUE\r\n'),
  );
  await cell(page, 0, 0).click();
  await page.keyboard.press('Control+v');
  const pasted = [
    ['A', '1000', 'Checked'],
    ['two\nlines', '', 'Not checked'],
    ['C', '3', 'Checked'],
  ];
  await expectRows(page, pasted);
  await expect(page.getByText('1 pasted value does not fit here.')).toBeVisible();
  await reload(page);
  await expectRows(page, pasted);

  // Copy a block with Shift and the arrow keys, and paste it one row lower.
  await cell(page, 0, 0).click();
  await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('Control+c');
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  // Windows changes line breaks in the clipboard.
  expect(copied.replaceAll('\r\n', '\n')).toBe('A\t1000\n"two\nlines"\t');
  await cell(page, 1, 0).click();
  await page.keyboard.press('Control+v');
  const moved = [pasted[0]!, ['A', '1000', 'Not checked'], ['two\nlines', '', 'Checked']];
  await expectRows(page, moved);

  // Clear a dragged selection, then undo everything and redo it.
  await cell(page, 0, 0).hover();
  await page.mouse.down();
  await cell(page, 2, 2).hover();
  await page.mouse.up();
  await page.keyboard.press('Delete');
  const empty = Array(3).fill(['', '', 'Not checked']);
  await expectRows(page, empty);
  await page.keyboard.press('Control+z');
  await expectRows(page, moved);
  await page.keyboard.press('Control+z');
  await expectRows(page, pasted);
  await page.keyboard.press('Control+Shift+z');
  await page.keyboard.press('Control+y');
  await expectRows(page, empty);
  await page.getByRole('button', { name: 'Undo' }).click();
  await reload(page);
  await expectRows(page, moved);
});

test('deleted and pasted records can be undone', async ({ page }) => {
  await openTable(page);
  await cell(page, 0, 0).waitFor({ state: 'detached' });
  await page.evaluate(() => navigator.clipboard.writeText('A\nB\nC\nD'));
  await page.getByRole('button', { name: 'New record' }).click();
  await expect(cell(page, 0, 0)).toBeVisible();
  await page.keyboard.press('Control+v');
  await expectRows(page, [['A'], ['B'], ['C'], ['D']]);

  // Rows B and C, selected by their numbers.
  await page.locator('[role=rowheader][data-row="1"]').click();
  await page.locator('[role=rowheader][data-row="2"]').click({ modifiers: ['Shift'] });
  await page.getByRole('button', { name: 'Delete 2 records' }).click();
  await expectRows(page, [['A'], ['D']]);
  await expect(cell(page, 2, 0)).toBeHidden();
  await page.keyboard.press('Control+z');
  await expectRows(page, [['A'], ['B'], ['C'], ['D']]);

  // Undoing the paste removes the three records it created.
  await page.keyboard.press('Control+z');
  await expect(cell(page, 1, 0)).toBeHidden();
  await expectRows(page, [['']]);
  await page.keyboard.press('Control+y');
  await expectRows(page, [['A'], ['B'], ['C'], ['D']]);
  await reload(page);
  await expectRows(page, [['A'], ['B'], ['C'], ['D']]);
});

test('columns can be resized and reordered', async ({ page }) => {
  const table = await openTable(
    page,
    [
      { name: 'Budget', type: 'NUMBER' },
      { name: 'Due', type: 'DATE' },
    ],
    1,
  );
  const headers = async () => (await table()).fields.map((field) => field.name);
  const width = async (name: string) =>
    (await page.getByRole('columnheader', { name }).boundingBox())!.width;

  const handle = (await page.getByRole('separator', { name: 'Resize Name' }).boundingBox())!;
  await page.mouse.move(handle.x + 4, handle.y + 10);
  await page.mouse.down();
  await page.mouse.move(handle.x + 124, handle.y + 10, { steps: 4 });
  await page.mouse.up();
  await expect.poll(() => width('Name')).toBe(320);
  await expect.poll(async () => (await table()).fields[0]!.width).toBe(320);
  await page.getByRole('separator', { name: 'Resize Due' }).press('ArrowRight');
  await expect.poll(() => width('Due')).toBe(220);

  await page
    .getByText('Due', { exact: true })
    .dragTo(page.getByRole('columnheader', { name: 'Name' }), {
      targetPosition: { x: 20, y: 10 },
    });
  await expect.poll(headers).toEqual(['Due', 'Name', 'Budget']);
  await page.getByRole('button', { name: 'Options for Budget' }).click();
  await page.getByRole('menuitem', { name: 'Move left' }).click();
  await expect.poll(headers).toEqual(['Due', 'Budget', 'Name']);
  await reload(page);
  await expect(page.getByRole('columnheader')).toHaveText(['', 'Due', 'Budget', 'Name', '']);
  expect(await width('Name')).toBe(320);
});

test('a change that cannot be saved is taken back', async ({ page }) => {
  await openTable(page, [], 1);
  await cell(page, 0, 0).click();
  await page.keyboard.type('Saved');
  await page.keyboard.press('Enter');
  await saved(page);

  await page.route('**/records', (route) =>
    route.request().method() === 'PATCH' ? route.abort() : route.continue(),
  );
  await cell(page, 0, 0).click();
  await page.keyboard.type('Lost');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Not saved.')).toBeVisible();
  await expect(cell(page, 0, 0)).toHaveText('Saved');

  // Undo goes back to the last change that was saved, not to the lost one.
  await page.unroute('**/records');
  await page.keyboard.press('Control+z');
  await expect(cell(page, 0, 0)).toHaveText('');
  await reload(page);
  await expect(cell(page, 0, 0)).toHaveText('');
});

test('long tables load while scrolling and draw only visible rows', async ({ page }) => {
  await openTable(page, [], 1);
  await page.evaluate(() =>
    navigator.clipboard.writeText(Array.from({ length: 250 }, (_, i) => `Row ${i + 1}`).join('\n')),
  );
  await cell(page, 0, 0).click();
  await page.keyboard.press('Control+v');
  await expect(page.getByRole('status')).toHaveText('', { timeout: 15_000 });
  await reload(page);
  await expect(cell(page, 0, 0)).toHaveText('Row 1');
  expect(await page.getByRole('row').count()).toBeLessThan(60);

  await cell(page, 0, 0).click();
  await expect(async () => {
    await page.keyboard.press('Control+End');
    await expect(cell(page, 249, 0)).toHaveText('Row 250', { timeout: 500 });
  }).toPass();
  expect(await page.getByRole('row').count()).toBeLessThan(60);
  await page.keyboard.press('Control+Home');
  await expect(cell(page, 0, 0)).toBeInViewport();
});
