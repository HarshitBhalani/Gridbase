import {
  HISTORY_DAYS,
  MAX_COMMENT_LENGTH,
  type Field,
  type FormDetail,
  type RecordActivity,
  type RecordComment,
  type WorkspaceRole,
} from '@gridbase/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { HistoryCleaner } from '../src/activity/history-cleaner.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { apiClient, newBase } from './support/api-key.js';
import { newClient, signedInClient, startApp, type TestClient } from './support/app.js';

const DAY = 24 * 60 * 60 * 1000;
const UNKNOWN = 'rec_zzzzzzzzzzzzzzzz';

describe('the activity of a record', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let owner: TestClient;
  let base: Awaited<ReturnType<typeof newBase>>;
  let records: string;
  let name: Field;
  let status: Field;

  beforeAll(async () => {
    app = await startApp();
    prisma = app.get(PrismaService);
    owner = (await newPerson('Asha')).client;
    base = await newBase(owner);
    records = `/api/tables/${base.tableId}/records`;
    status = await base.send(`tables/${base.tableId}/fields`, {
      name: 'Status',
      type: 'SELECT',
      choices: [{ name: 'Open' }, { name: 'Paid' }],
    });
    name = (await owner.get(`/api/tables/${base.tableId}`).expect(200)).body.fields[0];
  });

  afterAll(async () => {
    await app.close();
  });

  async function newPerson(called: string) {
    const client = await signedInClient(app);
    const { id } = await prisma.user.update({
      where: { email: client.email },
      data: { name: called },
      select: { id: true },
    });
    return { client, id };
  }

  /** Someone who is in the workspace with this role, which can be changed. */
  async function newMember(called: string, role: WorkspaceRole) {
    const { client, id: userId } = await newPerson(called);
    const { workspaceId } = base;
    await prisma.workspaceMember.create({ data: { workspaceId, userId, role } });
    const setRole = (next: WorkspaceRole) =>
      prisma.workspaceMember.update({
        where: { workspaceId_userId: { workspaceId, userId } },
        data: { role: next },
      });
    return { client, setRole };
  }

  const addRecord = async (values: object = {}): Promise<string> =>
    (await base.send(`tables/${base.tableId}/records`, { records: [{ values }] }))[0].id;
  const edit = (id: string, values: object, client = owner) =>
    client
      .patch(records)
      .send({ records: [{ id, values }] })
      .expect(200);
  const move = (to: 'delete' | 'restore', id: string, client = owner) =>
    client
      .post(`${records}/${to}`)
      .send({ ids: [id] })
      .expect(204);

  const activity = async (id: string, client = owner): Promise<RecordActivity> =>
    (await client.get(`${records}/${id}/activity`).expect(200)).body;
  const write = (id: string, text: string, client = owner) =>
    client.post(`${records}/${id}/comments`).send({ text });
  const written = async (id: string, text: string, client = owner): Promise<RecordComment> =>
    (await write(id, text, client).expect(201)).body;

  it('lets people write comments, and change only their own', async () => {
    const ravi = await newMember('Ravi', 'COMMENTER');
    const id = await addRecord({ [name.id]: 'Chair' });
    const first = await written(id, '  Is it blue?\n\nOr green?  ', ravi.client);
    expect(first).toEqual({
      id: expect.stringMatching(/^cmt_/),
      text: 'Is it blue?\n\nOr green?',
      by: 'Ravi',
      createdAt: expect.any(String),
      editedAt: null,
      mine: true,
    });
    const second = await written(id, '<b>Blue</b>');
    expect((await activity(id)).comments).toEqual([
      { ...second, by: 'Asha', text: '<b>Blue</b>', mine: true },
      { ...first, mine: false },
    ]);

    const change = (comment: RecordComment, client: TestClient, text = 'Red') =>
      client.patch(`/api/comments/${comment.id}`).send({ text });
    const { body: changed } = await change(first, ravi.client).expect(200);
    expect(changed).toEqual({ ...first, text: 'Red', editedAt: expect.any(String) });
    // Not even an owner can put words into the mouth of someone else.
    await change(first, owner).expect(403);
    await change(second, ravi.client).expect(403);
    await ravi.client.delete(`/api/comments/${second.id}`).expect(403);
    expect((await activity(id)).comments).toMatchObject([
      { text: '<b>Blue</b>', editedAt: null },
      { text: 'Red', editedAt: changed.editedAt },
    ]);

    await owner.delete(`/api/comments/${first.id}`).expect(204);
    await owner.delete(`/api/comments/${second.id}`).expect(204);
    await owner.delete(`/api/comments/${second.id}`).expect(404);
    await change(second, owner).expect(404);
    expect((await activity(id)).comments).toEqual([]);
  });

  it('lets viewers only read', async () => {
    const vera = await newMember('Vera', 'COMMENTER');
    const id = await addRecord();
    const comment = await written(id, 'Mine', vera.client);
    await vera.setRole('VIEWER');
    expect((await activity(id, vera.client)).comments).toMatchObject([{ text: 'Mine' }]);
    await write(id, 'More', vera.client).expect(403);
    await vera.client.patch(`/api/comments/${comment.id}`).send({ text: 'Other' }).expect(403);
    await vera.client.delete(`/api/comments/${comment.id}`).expect(403);
    await vera.setRole('EDITOR');
    await vera.client.delete(`/api/comments/${comment.id}`).expect(204);
  });

  it('is hidden from others', async () => {
    const stranger = (await newPerson('Mallory')).client;
    const other = await newBase(stranger);
    const id = await addRecord();
    const comment = await written(id, 'Secret');
    for (const [client, answer] of [
      [stranger, 404],
      [newClient(app), 401],
    ] as const) {
      await client.get(`${records}/${id}/activity`).expect(answer);
      await write(id, 'Hello', client).expect(answer);
      await client.patch(`/api/comments/${comment.id}`).send({ text: 'Hello' }).expect(answer);
      await client.delete(`/api/comments/${comment.id}`).expect(answer);
    }
    // Nor can the record be reached through a table of their own.
    const mine = `/api/tables/${other.tableId}/records/${id}`;
    await stranger.get(`${mine}/activity`).expect(404);
    await stranger.post(`${mine}/comments`).send({ text: 'Hello' }).expect(404);
    expect((await activity(id)).comments).toEqual([comment]);
  });

  it('belongs to records that exist and are not in the trash', async () => {
    await owner.get(`${records}/${UNKNOWN}/activity`).expect(404);
    await write(UNKNOWN, 'Hello').expect(404);

    const id = await addRecord();
    const comment = await written(id, 'Kept');
    const path = `/api/comments/${comment.id}`;
    await move('delete', id);
    await owner.get(`${records}/${id}/activity`).expect(404);
    await write(id, 'Hello').expect(404);
    await owner.patch(path).send({ text: 'Hello' }).expect(404);
    await owner.delete(path).expect(404);
    await move('restore', id);
    expect((await activity(id)).comments).toEqual([comment]);
  });

  it('refuses comments that are empty, too long or too many', async () => {
    const { client } = await newMember('Hasty', 'COMMENTER');
    const id = await addRecord();
    expect((await write(id, ' \n ').expect(400)).body.message).toContain(
      'text: Write something first',
    );
    await write(id, 'x'.repeat(MAX_COMMENT_LENGTH + 1)).expect(400);
    await write(id, 'a\u0000b').expect(400);

    for (let count = 0; count < 20; count++) await write(id, `${count}`, client).expect(201);
    const refused = await write(id, 'One more', client).expect(429);
    expect(Number(refused.headers['retry-after'])).toBeGreaterThan(0);
    // Others can go on.
    await write(id, 'Hello').expect(201);
  });

  it('says who changed what', async () => {
    const mira = (await newMember('Mira', 'EDITOR')).client;
    const [open, paid] = status.choices;
    const id = await addRecord({ [name.id]: 'Chair' });
    expect((await activity(id)).changes).toEqual([
      { id, action: 'created', by: 'Asha', at: expect.any(String), cells: [] },
    ]);

    await edit(id, { [name.id]: 'Armchair', [status.id]: open!.id }, mira);
    await edit(id, { [status.id]: paid!.id });
    // Nothing is different after this.
    await edit(id, { [status.id]: paid!.id });
    await move('delete', id, mira);
    await move('restore', id);
    const { changes } = await activity(id);
    expect(changes.map(({ action, by }) => [action, by])).toEqual([
      ['restored', 'Asha'],
      ['deleted', 'Mira'],
      ['changed', 'Asha'],
      ['changed', 'Mira'],
      ['created', 'Asha'],
    ]);
    // Choices by name, as they were called then.
    expect(changes[2]!.cells).toEqual([{ fieldId: status.id, before: 'Open', after: 'Paid' }]);
    expect(changes[3]!.cells).toHaveLength(2);
    expect(changes[3]!.cells).toEqual(
      expect.arrayContaining([
        { fieldId: name.id, before: 'Chair', after: 'Armchair' },
        { fieldId: status.id, before: null, after: 'Open' },
      ]),
    );
    const times = changes.map(({ at }) => Date.parse(at));
    expect(times).toEqual(times.toSorted((a, b) => b - a));
    expect(new Set(changes.map((change) => change.id)).size).toBe(5);
  });

  it('shortens long texts without breaking an emoji', async () => {
    const id = await addRecord();
    await edit(id, { [name.id]: 'x' + '😀'.repeat(600) });
    const [change] = (await activity(id)).changes;
    expect(change!.cells[0]!.after).toMatch(/^x(😀)+…$/u);
  });

  it('knows programs and forms, but tells them nothing', async () => {
    const program = apiClient(app, (await base.newKey({ name: 'Shop' })).key);
    const path = `/api/v1/bases/${base.baseId}/tables/${base.tableId}/records`;
    const { body: made } = await program
      .post(path)
      .send({ records: [{ values: { Name: 'From a program' } }] })
      .expect(201);
    const { id } = made[0];
    await program
      .patch(path)
      .send({ records: [{ id, values: { Status: 'Paid' } }] })
      .expect(200);
    await written(id, 'Between us');
    expect((await activity(id)).changes).toMatchObject([
      {
        action: 'changed',
        by: 'Shop (API)',
        cells: [{ fieldId: status.id, before: null, after: 'Paid' }],
      },
      { action: 'created', by: 'Shop (API)' },
    ]);
    await program.get(`${records}/${id}/activity`).expect(401);
    await program.get(`${path}/${id}/activity`).expect(404);
    expect((await program.get(`${path}/${id}`).expect(200)).text).not.toContain('Between us');
    const docs = await newClient(app).get('/api/v1/openapi.json').expect(200);
    expect(Object.keys(docs.body.paths).join(' ')).not.toMatch(/comments|activity/);

    const form: FormDetail = await base.send('forms', {
      name: 'Contact',
      tableId: base.tableId,
    });
    const { body: shared } = await owner
      .put(`/api/forms/${form.id}/share`)
      .send({ shared: true })
      .expect(200);
    await newClient(app)
      .post(`/api/open-forms/${shared.token}`)
      .send({ values: { [name.id]: 'From a form' } })
      .expect(204);
    const { body: page } = await owner.get(records).expect(200);
    const answer = page.records.at(-1).id;
    expect((await activity(answer)).changes).toMatchObject([
      { action: 'created', by: 'Contact (form)' },
    ]);
    // Nobody knows its name any more once it is deleted.
    await owner.delete(`/api/forms/${form.id}`).expect(204);
    expect((await activity(answer)).changes).toMatchObject([{ action: 'created', by: null }]);
  });

  it('forgets fields that are gone', async () => {
    const note = await base.send(`tables/${base.tableId}/fields`, { name: 'Note', type: 'TEXT' });
    const id = await addRecord();
    await edit(id, { [note.id]: 'Secret' });
    await edit(id, { [note.id]: 'More', [name.id]: 'Chair' });
    expect((await activity(id)).changes).toHaveLength(3);
    await owner.delete(`/api/fields/${note.id}`).expect(204);
    expect((await activity(id)).changes).toMatchObject([
      { action: 'changed', cells: [{ fieldId: name.id, before: null, after: 'Chair' }] },
      { action: 'created' },
    ]);
  });

  it('is kept for a while, and shows the newest part', async () => {
    const id = await addRecord();
    const { tableId } = base;
    const { id: userId } = await prisma.user.findFirstOrThrow({ where: { name: 'Asha' } });
    const numbers = Array.from({ length: 101 }, (_, index) => index);
    await prisma.comment.createMany({
      data: numbers.map((number) => ({
        id: `cmt_${String(number).padStart(16, '0')}`,
        tableId,
        recordId: id,
        userId,
        text: `Comment ${number}`,
        createdAt: new Date(Date.now() - DAY + number),
      })),
    });
    // The first half is older than what is kept.
    const daysAgo = (number: number) => (number < 50 ? HISTORY_DAYS + 1 : HISTORY_DAYS - 1);
    await prisma.recordChange.createMany({
      data: numbers.map((number) => ({
        tableId,
        recordId: id,
        action: 'changed',
        cells: [{ fieldId: name.id, before: number, after: number + 1 }],
        createdAt: new Date(Date.now() - daysAgo(number) * DAY),
      })),
    });
    const before = await activity(id);
    expect(before.comments).toHaveLength(100);
    expect(before.comments[0]!.text).toBe('Comment 100');
    // And who added the record, however long ago that was.
    expect(before.changes).toHaveLength(101);
    expect(before.changes[0]!.cells[0]!.after).toBe(101);
    expect(before.changes.at(-1)).toMatchObject({ id, action: 'created' });

    await app.get(HistoryCleaner).run();
    const { comments, changes } = await activity(id);
    expect(comments).toHaveLength(100);
    expect(changes).toHaveLength(52);
    expect(changes.at(-2)!.cells[0]!.before).toBe(50);
    expect(changes.at(-1)).toMatchObject({ id, action: 'created', by: 'Asha' });
  });
});
