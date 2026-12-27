import { expect, test } from '@playwright/test';
import type { CellValue } from '@gridbase/shared';
import { cell, expectRows, openTable, ownAddress, reload, saved, signUp } from './support';

test.use({ ...ownAddress(), permissions: ['clipboard-read', 'clipboard-write'] });

test('choices, times, ratings and links in the grid and the panel', async ({ page }) => {
  const table = await openTable(
    page,
    [
      { name: 'Tags', type: 'MULTISELECT', choices: [{ name: 'Urgent' }, { name: 'Design' }] },
      { name: 'Starts', type: 'DATETIME' },
      { name: 'Score', type: 'NUMBER', options: { format: 'rating', max: 5 } },
      { name: 'Site', type: 'TEXT', options: { format: 'url' } },
    ],
    2,
  );
  const post = async (path: string, data: object) => {
    const response = await page.request.post(`/api/${path}`, { data });
    expect(response.status()).toBe(201);
    return response.json();
  };
  const { id, baseId } = await table();
  const clients = await post(`bases/${baseId}/tables`, { name: 'Clients' });
  const { fields } = await (await page.request.get(`/api/tables/${clients.id}`)).json();
  await post(`tables/${clients.id}/records`, {
    records: ['Acme', 'Globex'].map((name) => ({ values: { [fields[0].id]: name } })),
  });
  await post(`tables/${id}/fields`, {
    name: 'Client',
    type: 'LINK',
    options: { tableId: clients.id },
    inverseName: 'Projects',
  });
  await reload(page);

  // A list stays open for several choices. All of them are one step for undo.
  await cell(page, 0, 1).dblclick();
  await page.getByRole('option', { name: 'Urgent' }).click();
  await page.getByRole('option', { name: 'Design' }).click();
  await expect(page.getByRole('option', { selected: true })).toHaveCount(2);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('listbox')).toBeHidden();
  await expect(cell(page, 0, 1)).toHaveText('UrgentDesign');
  await page.keyboard.press('Control+z');
  await expect(cell(page, 0, 1)).toHaveText('');
  await page.keyboard.press('Control+Shift+z');
  await expect(cell(page, 0, 1)).toHaveText('UrgentDesign');

  await cell(page, 0, 2).click();
  await page.keyboard.type('2026-12-31 9:30');
  await page.keyboard.press('Enter');
  await expect(cell(page, 0, 2)).toHaveText('2026-12-31 09:30');
  await cell(page, 0, 2).dblclick();
  // The first Enter is for the calendar of the browser, which is open.
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(cell(page, 0, 2)).toHaveText('2026-12-30 09:30');

  await cell(page, 0, 3).click();
  await page.keyboard.press('4');
  await page.keyboard.press('Enter');
  await expect(cell(page, 0, 3).getByRole('img')).toHaveAccessibleName('4 of 5');

  await cell(page, 0, 4).click();
  await page.keyboard.type('example.com');
  await page.keyboard.press('Enter');
  const link = cell(page, 0, 4).getByRole('link', { name: 'Open example.com' });
  await expect(link).toHaveAttribute('href', 'https://example.com/');

  // Typing opens the list with that search.
  await cell(page, 0, 5).click();
  await page.keyboard.type('glo');
  const search = page.getByRole('combobox', { name: 'Client, row 1' });
  await expect(search).toHaveValue('glo');
  await page.getByRole('option', { name: 'Globex' }).click();
  await search.fill('Initech');
  await page.getByRole('option', { name: 'Create “Initech”' }).click();
  await expect(cell(page, 0, 5)).toHaveText('GlobexInitech');
  await page.keyboard.press('Escape');

  // Names alone would not be enough to paste links.
  await cell(page, 0, 5).click();
  await page.keyboard.press('Control+c');
  await cell(page, 1, 5).click();
  await page.keyboard.press('Control+v');
  await expect(cell(page, 1, 5)).toHaveText('GlobexInitech');
  await page.keyboard.press('Control+z');
  await expect(cell(page, 1, 5)).toHaveText('');
  await reload(page);
  await expectRows(page, [['', 'UrgentDesign', '2026-12-30 09:30']]);
  await expect(cell(page, 0, 5)).toHaveText('GlobexInitech');

  // The same in the panel.
  await cell(page, 1, 0).click();
  await page.keyboard.press('Space');
  const panel = page.getByRole('dialog', { name: 'Unnamed record' });
  await panel.getByRole('radio', { name: '3 stars' }).check({ force: true });
  await panel.getByLabel('Starts').fill('2026-05-01T08:15');
  await panel.getByRole('button', { name: 'Client', exact: true }).click();
  await page.getByRole('option', { name: 'Acme' }).click();
  await page.keyboard.press('Escape');
  await expect(panel.getByRole('button', { name: 'Remove Acme' })).toBeVisible();
  await panel.getByRole('button', { name: 'Close' }).click();
  await expect(cell(page, 1, 2)).toHaveText('2026-05-01 08:15');
  await expect(cell(page, 1, 3).getByRole('img')).toHaveAccessibleName('3 of 5');
  await expect(cell(page, 1, 5)).toHaveText('Acme');
  await saved(page);
});

test('undo gives a link back to a record that is not on screen', async ({ page }) => {
  const table = await openTable(page, [], [{ Name: 'Website' }, { Name: 'App' }]);
  const { id, baseId, fields } = await table();
  const post = async (path: string, data: object) => {
    const response = await page.request.post(`/api/${path}`, { data });
    expect(response.status()).toBe(201);
    return response.json();
  };
  const tasks = await post(`bases/${baseId}/tables`, { name: 'Tasks' });
  const { fields: others } = await (await page.request.get(`/api/tables/${tasks.id}`)).json();
  const link = await post(`tables/${id}/fields`, {
    name: 'Tasks',
    type: 'LINK',
    options: { tableId: tasks.id },
  });
  const inverse = await page.request.patch(`/api/fields/${link.options.inverseId}`, {
    data: { options: { tableId: id, single: true } },
  });
  expect(inverse.ok()).toBe(true);
  const [draw] = await post(`tables/${tasks.id}/records`, {
    records: [{ values: { [others[0].id]: 'Draw' } }],
  });
  const read = async () => {
    const answer = await page.request.get(`/api/tables/${id}/records`);
    const { records } = await answer.json();
    return records.map(({ values }: { values: Record<string, { name: string }[] | null> }) =>
      (values[link.id] ?? []).map(({ name }) => name),
    );
  };
  const { records } = await (await page.request.get(`/api/tables/${id}/records`)).json();
  const website = records.find(
    ({ values }: { values: Record<string, CellValue> }) => values[fields[0]!.id] === 'Website',
  );
  await page.request.patch(`/api/tables/${id}/records`, {
    data: { records: [{ id: website.id, values: { [link.id]: [{ id: draw.id }] } }] },
  });
  expect(await read()).toEqual([['Draw'], []]);

  await reload(page);
  await page.getByRole('searchbox', { name: 'Search records' }).fill('App');
  await expect(cell(page, 1, 0)).toBeHidden();
  await expectRows(page, [['App', '']]);
  await cell(page, 0, 1).click();
  await page.keyboard.type('Dra');
  await page.getByRole('option', { name: 'Draw' }).click();
  await page.keyboard.press('Escape');
  await expect(cell(page, 0, 1)).toHaveText('Draw');
  await saved(page);
  expect(await read()).toEqual([[], ['Draw']]);
  await cell(page, 0, 0).click();
  await page.keyboard.press('Control+z');
  await expect(cell(page, 0, 1)).toHaveText('');
  await saved(page);
  await expect.poll(read).toEqual([['Draw'], []]);
});

test('viewers can read a table but not change it', async ({ page, browser }) => {
  const records: Record<string, CellValue>[] = [{ Name: 'Website', Paid: true }, { Name: 'Shop' }];
  const table = await openTable(page, [{ name: 'Paid', type: 'CHECKBOX' }], records);
  const { id, baseId } = await table();
  const { workspaceId } = await (await page.request.get(`/api/bases/${baseId}`)).json();
  const invited = await page.request.put(`/api/workspaces/${workspaceId}/invite`, {
    data: { role: 'VIEWER' },
  });
  const { invite } = await invited.json();

  const guest = await (await browser.newContext()).newPage();
  await signUp(guest);
  expect((await guest.request.post(`/api/invites/${invite.token}/join`)).ok()).toBe(true);
  await guest.goto(`/app/tables/${id}`);
  await expectRows(guest, [
    ['Website', 'Checked'],
    ['Shop', 'Not checked'],
  ]);
  for (const name of ['New record', 'New field', 'Delete record', 'Undo', 'Create a view']) {
    await expect(guest.getByRole('button', { name })).toHaveCount(0);
  }

  await cell(guest, 0, 0).click();
  await guest.keyboard.type('Changed');
  await guest.keyboard.press('Delete');
  await cell(guest, 0, 1).getByRole('img').click();
  await expectRows(guest, [['Website', 'Checked']]);
  await cell(guest, 0, 0).click();
  await guest.keyboard.press('Enter');
  const panel = guest.getByRole('dialog', { name: 'Website' });
  await expect(panel.getByRole('button', { name: 'Delete record' })).toHaveCount(0);
  await expect(panel.getByRole('checkbox')).toHaveCount(0);
  await panel.getByRole('button', { name: 'Close' }).click();

  // A search is only for themselves.
  await guest.getByRole('searchbox', { name: 'Search records' }).fill('shop');
  await expect(cell(guest, 0, 0)).toHaveText('Shop');
  await expect(guest.getByRole('button', { name: 'Save as new view' })).toHaveCount(0);
  await guest.context().close();
});
