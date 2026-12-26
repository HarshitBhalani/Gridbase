import { expect, test } from '@playwright/test';
import { cell, openTable, ownAddress, saved } from './support';

test.use(ownAddress());

/** One green pixel. */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAEBgIApD5fRAAAAABJRU5ErkJggg==',
  'base64',
);

test('files can be added to a record, opened and removed', async ({ page }) => {
  await openTable(page, [], [{ Name: 'Website' }]);
  await page.getByRole('button', { name: 'New field' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill('Photos');
  await page.getByLabel('Type').selectOption('Files');
  await page.getByRole('button', { name: 'Create field' }).click();
  await expect(page.getByRole('columnheader', { name: 'Photos' })).toBeVisible();

  // Files cannot be typed, so the record opens.
  await cell(page, 0, 1).dblclick();
  const panel = page.getByRole('dialog');
  await panel.getByLabel('Photos').setInputFiles([
    { name: 'green.png', mimeType: 'image/png', buffer: PNG },
    { name: 'notes.html', mimeType: 'text/html', buffer: Buffer.from('<h1>Notes</h1>') },
  ]);
  const files = panel.getByRole('listitem');
  await expect(files).toHaveCount(2);
  // The picture is really shown, not only its name.
  await expect
    .poll(() => files.locator('img').evaluate((image: HTMLImageElement) => image.naturalWidth))
    .toBe(1);

  await panel
    .getByLabel('Photos')
    .setInputFiles([{ name: 'film.mp4', mimeType: 'video/mp4', buffer: Buffer.alloc(4_000_001) }]);
  await expect(panel.getByRole('alert')).toHaveText('“film.mp4” is larger than 4 MB.');

  // Pages are only ever saved, never opened as a part of Gridbase.
  const download = page.waitForEvent('download');
  await panel.getByRole('link', { name: 'notes.html' }).click();
  expect((await download).suggestedFilename()).toBe('notes.html');

  await panel.getByRole('button', { name: 'Remove notes.html' }).click();
  await expect(files).toHaveCount(1);
  await saved(page);
  await page.reload();
  await expect(cell(page, 0, 1)).toHaveText('green.png');

  await cell(page, 0, 1).click();
  await page.keyboard.press('Delete');
  await expect(cell(page, 0, 1)).toHaveText('');
  await page.keyboard.press('Control+z');
  await expect(cell(page, 0, 1)).toHaveText('green.png');
});
