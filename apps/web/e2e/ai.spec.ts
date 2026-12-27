import type { CellValue } from '@gridbase/shared';
import { expect, test, type Page } from '@playwright/test';
import { KEY, recordsIn, startClaude } from './claude';
import { cell, expectRows, openTable, ownAddress, reload, signUp } from './support';

test.use(ownAddress());
// They share the address of the stand-in for Claude.
test.describe.configure({ mode: 'serial' });

let claude: Awaited<ReturnType<typeof startClaude>>;
test.beforeAll(async () => {
  claude = await startClaude();
});
test.beforeEach(() => {
  claude.asked = [];
});
test.afterAll(() => claude.stop());

async function connect(page: Page, key = KEY) {
  await page.getByLabel('Key for the Claude API').fill(key);
  await page.getByRole('button', { name: 'Connect' }).click();
}

test('a description becomes a base', async ({ page }) => {
  await signUp(page);
  await page.getByRole('button', { name: 'Describe what you need' }).click();
  const dialog = page.getByRole('dialog', { name: 'New base' });

  // The key comes first, even before there is a workspace.
  await connect(page, 'sk-ant-wrong');
  await expect(dialog.getByText('Claude does not accept this key')).toBeVisible();
  await connect(page);
  await dialog.getByLabel('What do you want to keep track of?').fill('Clients and their projects');
  claude.reply = () => ({
    name: 'Studio',
    tables: [
      {
        name: 'Clients',
        fields: [
          { name: 'Stage', type: 'SELECT', choices: ['Lead', 'Customer'] },
          { name: 'Since', type: 'DATE', choices: [] },
        ],
        records: [['Harbor Coffee', 'Customer', '2026-03-01']],
      },
      {
        name: 'Projects',
        fields: [{ name: 'Price', type: 'NUMBER', choices: [] }],
        records: [
          ['New website', '4200'],
          ['Logo', ''],
        ],
      },
    ],
  });
  await dialog.getByRole('button', { name: 'Make tables' }).click();
  await expect(dialog.getByRole('list', { name: 'Fields of Clients' })).toHaveText(
    'NameStageSince',
  );
  await expect(dialog.getByLabel('Name', { exact: true })).toHaveValue('Studio');
  expect(await (await page.request.get('/api/workspaces')).json()).toHaveLength(1);
  expect(claude.asked[0]!.messages[0]!.content).toContain('Clients and their projects');

  await dialog.getByRole('button', { name: 'Create base' }).click();
  await expect(page.getByRole('grid', { name: 'Clients' })).toBeVisible();
  await expectRows(page, [['Harbor Coffee', 'Customer', '2026-03-01']]);
  await page.getByRole('navigation', { name: 'Tables' }).getByText('Projects').click();
  await expectRows(page, [
    ['New website', '4200'],
    ['Logo', ''],
  ]);
});

test('a field is filled in for many records', async ({ page }) => {
  const detail = await openTable(
    page,
    [
      { name: 'Message', type: 'TEXT' },
      { name: 'Mood', type: 'SELECT', choices: [{ name: 'Happy' }, { name: 'Angry' }] },
      { name: 'Private', type: 'TEXT' },
    ],
    Array.from({ length: 25 }, (_, index) => ({
      Name: `Person ${index + 1}`,
      Message: index === 1 ? null : index % 2 ? 'Never again!' : 'Thank you!',
      Mood: index === 0 ? 'Angry' : null,
      Private: 'secret',
    })),
  );
  const open = async () => {
    await page.getByRole('button', { name: 'Options for Mood' }).click();
    await page.getByRole('menuitem', { name: 'Fill in with AI' }).click();
  };
  const dialog = page.getByRole('dialog', { name: 'Fill in “Mood” with AI' });
  await open();
  await connect(page);
  await dialog.getByLabel('What belongs in “Mood”?').fill('How the person feels');
  await expect(dialog.getByRole('checkbox', { name: 'Mood' })).not.toBeChecked();
  await dialog.getByRole('checkbox', { name: 'Private' }).uncheck();
  await dialog.getByLabel('How many records').selectOption('Up to 100 records');
  claude.reply = (content) => ({
    cells: recordsIn(content).map(({ record, values }) => ({
      record,
      value: values.Message ? (values.Message === 'Thank you!' ? 'Happy' : 'Angry') : null,
    })),
  });
  await dialog.getByRole('button', { name: 'Fill in', exact: true }).click();
  await expect(
    dialog.getByText('Filled in 23 of 24 records. The others do not say enough.'),
  ).toBeVisible();
  expect(claude.asked).toHaveLength(3);
  expect(JSON.stringify(claude.asked)).not.toContain('secret');
  await dialog.getByRole('button', { name: 'Close' }).click();

  // What was there stays.
  const moods = ['Angry', '', 'Happy', 'Angry', 'Happy'];
  const rows = moods.map((mood, index) => [
    `Person ${index + 1}`,
    index === 1 ? '' : index % 2 ? 'Never again!' : 'Thank you!',
    mood,
  ]);
  await expectRows(page, rows);
  await reload(page);
  await expectRows(page, rows);

  // One step back takes back all of it.
  await open();
  await dialog.getByLabel('What belongs in “Mood”?').fill('How the person feels');
  await dialog.getByRole('checkbox', { name: 'Only empty cells' }).uncheck();
  await dialog.getByLabel('How many records').selectOption('Up to 100 records');
  claude.reply = (content) => ({
    cells: recordsIn(content).map(({ record }) => ({ record, value: 'Happy' })),
  });
  await dialog.getByRole('button', { name: 'Fill in', exact: true }).click();
  await expect(dialog.getByText('Filled in 25 of 25 records.')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(cell(page, 1, 2)).toHaveText('Happy');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expectRows(page, rows);
  await page.getByRole('button', { name: 'Redo' }).click();
  await expect(cell(page, 1, 2)).toHaveText('Happy');
  await expect(cell(page, 0, 2)).toHaveText('Happy');
  await page.getByRole('button', { name: 'Undo' }).click();
  await reload(page);
  await expectRows(page, rows);
  expect((await detail()).fields).toHaveLength(4);
});

test('filling in can be stopped, and says why it fails', async ({ page }) => {
  const table = await openTable(page, [{ name: 'City', type: 'TEXT' }], 40);
  await page.getByRole('button', { name: 'Options for City' }).click();
  await page.getByRole('menuitem', { name: 'Fill in with AI' }).click();
  await connect(page);
  const dialog = page.getByRole('dialog', { name: 'Fill in “City” with AI' });
  await dialog.getByLabel('What belongs in “City”?').fill('Any city');
  await dialog.getByLabel('How many records').selectOption('Up to 100 records');

  let answers = 0;
  claude.reply = (content) =>
    ++answers === 1
      ? { cells: recordsIn(content).map(({ record }) => ({ record, value: 'Pune' })) }
      : new Promise(() => {});
  await dialog.getByRole('button', { name: 'Fill in', exact: true }).click();
  await expect(dialog.getByText('10 of 40 records')).toBeVisible();
  await dialog.getByRole('button', { name: 'Stop' }).click();
  await expect(dialog.getByText('Stopped. Filled in 10 of 10 records.')).toBeVisible();

  // An answer that does not fit is not saved.
  claude.reply = () => ({ cells: 'none' });
  await dialog.getByRole('button', { name: 'Fill in', exact: true }).click();
  await expect(dialog.getByText('The answer of Claude was not complete.')).toBeVisible();
  await expect(dialog.getByLabel('What belongs in “City”?')).toHaveValue('Any city');
  await dialog.getByRole('button', { name: 'Close' }).click();
  // Several requests are sent at once, so the ten that were answered can be anywhere in the table.
  const { id, fields } = await table();
  const { records } = await (await page.request.get(`/api/tables/${id}/records`)).json();
  const cities = records.map(
    ({ values }: { values: Record<string, CellValue> }) => values[fields[1]!.id],
  );
  expect(cities.filter((city: CellValue) => city === 'Pune')).toHaveLength(10);
});

test('owners decide about the key', async ({ page, browser }) => {
  await signUp(page);
  await page.request.post('/api/workspaces', { data: { name: 'Agency' } });
  await page.reload();
  await page.getByRole('link', { name: 'Agency' }).first().click();
  await page.getByRole('button', { name: 'AI', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'AI' });
  await connect(page);
  await expect(dialog.getByRole('button', { name: 'Remove the key' })).toBeVisible();
  await expect(dialog.getByLabel('Key for the Claude API')).toHaveValue('');
  await expect(dialog.getByPlaceholder('Ends in 1234')).toBeVisible();
  await dialog.getByLabel('Model').selectOption('Claude Haiku 5.5: costs least');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Close' }).click();

  const workspaceId = page.url().split('/').at(-1)!;
  const invite = await page.request.put(`/api/workspaces/${workspaceId}/invite`, {
    data: { role: 'CREATOR' },
  });
  const context = await browser.newContext(ownAddress());
  const member = await context.newPage();
  await signUp(member);
  await member.request.post(`/api/invites/${(await invite.json()).invite.token}/join`);
  await member.goto(`/app/workspaces/${workspaceId}`);
  await member.getByRole('button', { name: 'AI', exact: true }).click();
  await expect(member.getByText('This workspace uses Claude Haiku 5.5.')).toBeVisible();
  await expect(member.getByLabel('Key for the Claude API')).toBeHidden();
  await member.keyboard.press('Escape');

  await page.getByRole('button', { name: 'AI', exact: true }).click();
  await dialog.getByRole('button', { name: 'Remove the key' }).click();
  await expect(dialog.getByRole('button', { name: 'Connect' })).toBeVisible();
  await member.reload();
  await member.getByRole('button', { name: 'New base' }).click();
  await member.getByText('Describe it').click();
  await expect(member.getByText('An owner of the workspace has to enter it first.')).toBeVisible();
  await context.close();
});
