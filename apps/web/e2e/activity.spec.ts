import { expect, test } from '@playwright/test';
import { openTable, ownAddress, saved, signUp } from './support';

test.use(ownAddress());

test('people can comment on a record and see what was changed', async ({ page, browser }) => {
  await openTable(
    page,
    [
      { name: 'Status', type: 'SELECT', choices: [{ name: 'Open' }, { name: 'Done' }] },
      { name: 'Budget', type: 'NUMBER' },
    ],
    [{ Name: 'Website', Status: 'Open' }],
  );
  const open = async (of: typeof page) => {
    await of.getByRole('row').filter({ hasText: 'Website' }).hover();
    await of.getByRole('button', { name: 'Open record 1' }).click();
    return of.getByRole('region', { name: 'Comments and history' });
  };
  const activity = await open(page);
  const comments = activity.getByRole('article');
  await expect(activity.getByText('No comments yet.')).toBeVisible();

  const field = activity.getByRole('textbox', { name: 'Write a comment' });
  await field.fill('First line\nSecond line');
  await activity.getByRole('button', { name: 'Send' }).click();
  await expect(comments).toHaveCount(1);
  await expect(field).toHaveValue('');
  await field.fill('Call them');
  await field.press('Control+Enter');
  await expect(comments).toHaveCount(2);
  await expect(comments.first()).toContainText('Call them');
  await expect(activity.getByRole('button', { name: 'Comments (2)' })).toBeVisible();

  await comments.first().getByRole('button', { name: 'Edit comment' }).click();
  const edited = activity.getByRole('textbox', { name: 'Your comment' });
  await edited.press('Escape');
  await expect(edited).toBeHidden();
  await comments.first().getByRole('button', { name: 'Edit comment' }).click();
  await edited.fill('Called them');
  await activity.getByRole('button', { name: 'Save' }).click();
  await expect(comments.first()).toContainText('(edited)');
  await expect(comments.first()).toContainText('Called them');
  await comments.last().getByRole('button', { name: 'Delete comment' }).click();
  await comments.last().getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(comments).toHaveCount(1);

  const panel = page.getByRole('dialog');
  await panel.getByLabel('Status').selectOption('Done');
  await panel.getByLabel('Budget').fill('250');
  await panel.getByLabel('Budget').press('Tab');
  await saved(page);
  await activity.getByRole('button', { name: 'History' }).click();
  await expect(activity.locator('del')).toHaveText(['empty', 'Open']);
  await expect(activity.locator('ins')).toHaveText(['250', 'Done']);
  await expect(activity.getByText('Added this record')).toBeVisible();

  // Viewers can read all of it, but not write.
  const [workspace] = await (await page.request.get('/api/workspaces')).json();
  const invited = await page.request.put(`/api/workspaces/${workspace.id}/invite`, {
    data: { role: 'VIEWER' },
  });
  const { invite } = await invited.json();
  const viewer = await (await browser.newContext()).newPage();
  await signUp(viewer);
  expect((await viewer.request.post(`/api/invites/${invite.token}/join`)).ok()).toBe(true);
  await viewer.goto(page.url());
  const seen = await open(viewer);
  await expect(seen.getByRole('article')).toContainText('Called them');
  await expect(seen.getByRole('textbox')).toHaveCount(0);
  await expect(seen.getByRole('button', { name: 'Edit comment' })).toHaveCount(0);
  await expect(seen.getByRole('button', { name: 'Delete comment' })).toHaveCount(0);
});
