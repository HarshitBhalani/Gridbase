import type { Attachment, TableRecord } from '@gridbase/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { FileCleaner } from '../src/files/file-cleaner.js';
import { STORAGE } from '../src/files/files.service.js';
import type { Storage } from '../src/files/storage.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { TrashService } from '../src/trash/trash.service.js';
import { apiClient, newBase } from './support/api-key.js';
import { newClient, signedInClient, startApp, type TestClient } from './support/app.js';

const PNG = Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), Buffer.from('pixels')]);
const BINARY = 'application/octet-stream';

describe('Files', () => {
  let app: NestExpressApplication;
  let owner: TestClient;

  beforeAll(async () => {
    app = await startApp();
    owner = await signedInClient(app);
  });
  afterAll(() => app.close());

  const upload = (client: TestClient, tableId: string, name: string, content: Buffer | string) =>
    client
      .post(`/api/tables/${tableId}/files`)
      .query({ name })
      .set('Content-Type', BINARY)
      .send(content);

  /** A table with a field for files. */
  async function newTable(client = owner) {
    const base = await newBase(client);
    const field = await base.send(`tables/${base.tableId}/fields`, {
      name: 'Photos',
      type: 'FILES',
    });
    const save = (id: string | undefined, files: unknown) => {
      const record = { id, values: { [field.id]: files } };
      const path = `/api/tables/${base.tableId}/records`;
      return (id ? client.patch(path) : client.post(path)).send({ records: [record] });
    };
    return { ...base, fieldId: field.id as string, save };
  }

  it('keeps files and gives them back to members only', async () => {
    const { tableId, fieldId, save } = await newTable();
    const { body: photo } = await upload(owner, tableId, 'Über uns/1.png', PNG).expect(201);
    expect(photo).toEqual({
      id: expect.stringMatching(/^file_/),
      name: 'Über uns_1.png',
      type: 'image/png',
      size: PNG.length,
    });
    // The name does not decide what a file is.
    const { body: page } = await upload(owner, tableId, 'photo.png', '<script>1</script>');
    expect(page.type).toBe(BINARY);

    const { body: created } = await save(undefined, [{ id: photo.id, name: 'Other' }, page]);
    expect(created[0].values[fieldId]).toEqual([photo, page]);

    const shown = await owner.get(`/api/files/${photo.id}`).expect(200);
    expect(shown.body).toEqual(PNG);
    expect(shown.headers).toMatchObject({
      'content-type': 'image/png',
      'content-disposition': "inline; filename*=UTF-8''%C3%9Cber%20uns_1.png",
      'content-security-policy': "default-src 'none'; sandbox",
      'x-content-type-options': 'nosniff',
    });
    const saved = await owner.get(`/api/files/${page.id}`).expect(200);
    expect(saved.headers['content-type']).toBe(BINARY);
    expect(saved.headers['content-disposition']).toMatch(/^attachment/);

    await newClient(app).get(`/api/files/${photo.id}`).expect(401);
    const stranger = await signedInClient(app);
    await stranger.get(`/api/files/${photo.id}`).expect(404);
    await upload(stranger, tableId, 'a.txt', 'a').expect(404);
  });

  it('checks cells with files', async () => {
    const { tableId, save } = await newTable();
    const other = await newTable();
    const { body: file } = await upload(owner, tableId, 'a.txt', 'a').expect(201);
    const { body: foreign } = await upload(owner, other.tableId, 'b.txt', 'b').expect(201);

    for (const files of ['a.txt', [file.id], [{ id: file.id }, { id: file.id }], [foreign]]) {
      const { body } = await save(undefined, files).expect(400);
      expect(body.message).toMatch(/Photos|File not found/);
    }
    const { body: empty } = await save(undefined, []).expect(201);
    expect(Object.values(empty[0].values)).toContain(null);
  });

  it('limits the size of files, and of all files of a workspace', async () => {
    const { tableId } = await newTable();
    const { body } = await upload(owner, tableId, 'big', Buffer.alloc(1_000_001)).expect(413);
    expect(body.message).toBe('Files can have up to 1 MB');
    await upload(owner, tableId, 'empty', '').expect(400);
    await owner.post(`/api/tables/${tableId}/files?name=a.json`).send({ json: true }).expect(415);
    await upload(owner, tableId, '', 'a').expect(400);

    for (let i = 0; i < 3; i++) {
      await upload(owner, tableId, 'big', Buffer.alloc(1_000_000)).expect(201);
    }
    const { body: full } = await upload(owner, tableId, 'more', 'a').expect(403);
    expect(full.message).toBe('The files of a workspace can have up to 3 MB together');
  });

  it('finds records by their files', async () => {
    const { tableId, fieldId, save } = await newTable();
    const { body: file } = await upload(owner, tableId, 'Invoice 7.pdf', '%PDF-1.7').expect(201);
    expect(file.type).toBe('application/pdf');
    const { body: created } = await save(undefined, [file]).expect(201);
    await save(undefined, null).expect(201);

    const find = async (query: object) => {
      const { body } = await owner.post(`/api/tables/${tableId}/records/query`).send(query);
      return (body.records as TableRecord[] | undefined)?.map(({ id }) => id) ?? body.message;
    };
    const filter = (operator: string) => ({ conditions: [{ fieldId, operator }] });
    expect(await find({ search: 'invoice' })).toEqual([created[0].id]);
    expect(await find({ search: 'file_' })).toEqual([]);
    expect(await find({ filter: filter('isNotEmpty') })).toEqual([created[0].id]);
    expect(await find({ filter: filter('isEmpty') })).toHaveLength(1);
    expect(await find({ filter: filter('is') })).toMatch(/does not work/);
    expect(await find({ sort: [{ fieldId }] })).toBe('Photos: This cannot be sorted');
  });

  it('works through the public API, with links that open without a key', async () => {
    const { baseId, tableId, newKey } = await newTable();
    const client = apiClient(app, (await newKey()).key);
    const path = `/api/v1/bases/${baseId}/tables/${tableId}`;
    const { body: file } = await client
      .post(`${path}/files?name=logo.png`)
      .set('Content-Type', BINARY)
      .send(PNG)
      .expect(201);
    await client
      .post(`${path}/records`)
      .send({ records: [{ values: { Photos: [{ id: file.id }] } }] })
      .expect(201);
    const reader = apiClient(app, (await newKey({ access: 'READ' })).key);
    await reader.post(`${path}/files?name=a`).set('Content-Type', BINARY).send('a').expect(403);

    for (const keys of ['name', 'id']) {
      const { body } = await reader.get(`${path}/records?keys=${keys}`).expect(200);
      const [photo] = Object.values(body.records[0].values).find(Array.isArray) as Attachment[];
      expect(photo).toEqual({ ...file, url: expect.stringMatching(process.env.WEB_URL!) });
      const link = photo!.url!.slice(process.env.WEB_URL!.length);
      const { body: content, headers } = await newClient(app).get(link).expect(200);
      expect(content).toEqual(PNG);
      expect(headers['cross-origin-resource-policy']).toBe('cross-origin');

      const later = link.replace(/expires=\d+/, 'expires=9999999999');
      await newClient(app).get(later).expect(403);
      await newClient(app).get(link.replace(file.id, 'file_0000000000000000')).expect(403);
    }
  });

  it('shows files to visitors of a shared page', async () => {
    const { baseId, tableId, fieldId, save } = await newTable();
    const { body: photo } = await upload(owner, tableId, 'a.png', PNG).expect(201);
    await save(undefined, [photo]).expect(201);
    const element = {
      id: 'elem_0000000000000000',
      type: 'list',
      title: 'Photos',
      width: 12,
      height: 'medium',
      tableId,
      fields: [fieldId],
      editable: false,
    };
    const { body } = await owner
      .post(`/api/bases/${baseId}/element-data`)
      .send({ element })
      .expect(200);
    const [shown] = body.page.records[0].values[fieldId];
    await newClient(app).get(shown.url).expect(200);
  });

  it('leaves files out of forms', async () => {
    const { tableId, send } = await newTable();
    const form = await send('forms', { name: 'Contact', tableId });
    expect(form.content.questions).toHaveLength(1);
  });

  it('deletes files that are no longer used', async () => {
    const { tableId, save } = await newTable();
    const prisma = app.get(PrismaService);
    const cleaner = app.get(FileCleaner);
    const storage = app.get<Storage>(STORAGE);
    const names = ['used', 'cleared', 'trashed', 'never used'];
    const files: Attachment[] = [];
    for (const name of names) files.push((await upload(owner, tableId, name, name)).body);
    const [used, cleared, trashed] = files;
    const create = async (file: unknown) => (await save(undefined, [file])).body[0].id as string;
    await create(used);
    const changed = await create(cleared);
    const deleted = await create(trashed);
    await owner
      .post(`/api/tables/${tableId}/records/delete`)
      .send({ ids: [deleted] })
      .expect(204);
    await save(changed, null).expect(200);

    const kept = async () => {
      const rows = await prisma.file.findMany({ where: { id: { in: files.map(({ id }) => id) } } });
      return rows.map(({ name }) => name).sort();
    };
    const aDayLater = async () => {
      const unusedSince = new Date(Date.now() - 25 * 60 * 60 * 1000);
      const where = { tableId, unusedSince: { not: null } };
      await prisma.file.updateMany({ where, data: { unusedSince } });
      await cleaner.run();
    };
    await cleaner.run();
    expect(await kept()).toEqual([...names].sort());
    // Undo works until the file is really gone.
    await save(changed, [cleared]).expect(200);
    await aDayLater();
    expect(await kept()).toEqual(['cleared', 'trashed', 'used']);
    await save(changed, null).expect(200);
    await cleaner.run();
    await aDayLater();
    expect(await kept()).toEqual(['trashed', 'used']);
    expect(await storage.read(cleared!.id)).toBeUndefined();
    await save(changed, [cleared]).expect(400);

    await owner.delete(`/api/tables/${tableId}`).expect(204);
    await owner.get(`/api/files/${used!.id}`).expect(404);
    // Everything in the trash can come back, with its files.
    await cleaner.run();
    await aDayLater();
    expect(await kept()).toEqual(['trashed', 'used']);
    await app.get(TrashService).removeTable(tableId);
    await cleaner.run();
    expect(await kept()).toEqual([]);
  });

  it('keeps the files of deleted fields and bases until they are gone for good', async () => {
    const prisma = app.get(PrismaService);
    const count = async (tableId: string) => {
      await app.get(FileCleaner).run();
      return prisma.file.count({ where: { tableId, unusedSince: null } });
    };
    for (const kind of ['fields', 'bases'] as const) {
      const { baseId, tableId, fieldId, save } = await newTable();
      const { body: file } = await upload(owner, tableId, 'a.txt', 'a').expect(201);
      await save(undefined, [file]).expect(201);
      await owner.delete(`/api/${kind}/${kind === 'bases' ? baseId : fieldId}`).expect(204);
      expect(await count(tableId)).toBe(1);
      const trash = app.get(TrashService);
      await (kind === 'bases' ? trash.removeBase(baseId) : trash.removeField(fieldId));
      expect(await count(tableId)).toBe(0);
    }
  });

  it('tells the web app how large files can be', async () => {
    const { body } = await newClient(app).get('/api/settings').expect(200);
    expect(body.maxFileBytes).toBe(1_000_000);
  });
});
