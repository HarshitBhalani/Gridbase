import { randomInt, randomUUID } from 'node:crypto';
import type { CellValue, FieldOptions, FieldType, TableDetail } from '@gridbase/shared';
import { expect, type Page } from '@playwright/test';

export const PASSWORD = 'correct horse battery';

export async function signUp(page: Page) {
  const email = `${randomUUID()}@example.com`;
  await page.goto('/signup');
  await page.getByRole('textbox', { name: 'Name' }).fill('Asha');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL('/app');
  return email;
}

/** Login limits are per address and outlive a test run, so every test file gets its own. */
export const ownAddress = () => ({
  extraHTTPHeaders: { 'X-Forwarded-For': `203.0.${randomInt(256)}.${randomInt(1, 255)}` },
});

export const cell = (page: Page, row: number, col: number) =>
  page.locator(`[role=gridcell][data-row="${row}"][data-col="${col}"]`);

/** The visible text of the first rows. A ticked checkbox reads "Checked". */
export async function expectRows(page: Page, rows: string[][]) {
  for (const [row, texts] of rows.entries()) {
    for (const [col, text] of texts.entries()) {
      const target = cell(page, row, col);
      if (text.endsWith('hecked')) {
        await expect(target.getByRole('img')).toHaveAccessibleName(text);
      } else await expect(target).toHaveText(text, { useInnerText: false });
    }
  }
}

export const saved = (page: Page) => expect(page.getByText('Saving…')).toBeHidden();

export async function reload(page: Page) {
  await saved(page);
  await page.reload();
  await expect(page.getByRole('grid')).toBeVisible();
}

/**
 * Opens a new table with a "Name" field and the given others. `rows` holds values by field name,
 * or is the number of empty records.
 */
export async function openTable(
  page: Page,
  fields: {
    name: string;
    type: FieldType;
    choices?: { name: string }[];
    options?: FieldOptions;
  }[] = [],
  rows: number | Record<string, CellValue>[] = 0,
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
  const detail = async (): Promise<TableDetail> =>
    (await page.request.get(`/api/tables/${table.id}`)).json();
  const records = typeof rows === 'number' ? Array.from({ length: rows }, () => ({})) : rows;
  if (records.length > 0) {
    const { fields: known } = await detail();
    await post(`tables/${table.id}/records`, {
      records: records.map((record) => ({
        values: Object.fromEntries(
          Object.entries(record).map(([name, value]) => {
            const field = known.find((other) => other.name === name)!;
            const choice = field.choices.find((other) => other.name === value);
            return [field.id, choice?.id ?? value];
          }),
        ),
      })),
    });
  }
  await page.goto(`/app/tables/${table.id}`);
  await expect(page.getByRole('grid')).toBeVisible();
  return detail;
}
