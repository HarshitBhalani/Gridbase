import type { Field, TableDetail, TableRecord } from '@gridbase/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Pool } from 'pg';
import { PG_POOL } from '../src/database/pg-pool.js';
import { signedInClient, startApp, type TestClient } from './support/app.js';

describe('fields and records', () => {
  let app: NestExpressApplication;
  let owner: TestClient;
  let stranger: TestClient;
  let workspaceId: string;
  let baseId: string;

  beforeAll(async () => {
    app = await startApp();
    [owner, stranger] = await Promise.all([signedInClient(app), signedInClient(app)]);
    const workspace = await owner.post('/api/workspaces').send({ name: 'Agency' }).expect(201);
    workspaceId = workspace.body.id;
    baseId = await newBase();
  });

  afterAll(async () => {
    await app.close();
  });

  async function newBase(): Promise<string> {
    const base = await owner.post(`/api/workspaces/${workspaceId}/bases`).send({ name: 'CRM' });
    return base.body.id;
  }

  async function newTable(inBase = baseId): Promise<{ id: string; name: Field }> {
    const table = await owner.post(`/api/bases/${inBase}/tables`).send({ name: 'T' }).expect(201);
    const detail = await owner.get(`/api/tables/${table.body.id}`).expect(200);
    return { id: table.body.id, name: (detail.body as TableDetail).fields[0]! };
  }

  async function addField(tableId: string, body: object): Promise<Field> {
    return (await owner.post(`/api/tables/${tableId}/fields`).send(body).expect(201)).body;
  }

  async function addRecords(tableId: string, ...values: object[]): Promise<TableRecord[]> {
    const response = await owner
      .post(`/api/tables/${tableId}/records`)
      .send({ records: values.map((item) => ({ values: item })) })
      .expect(201);
    return response.body;
  }

  async function records(tableId: string, query = ''): Promise<TableRecord[]> {
    return (await owner.get(`/api/tables/${tableId}/records${query}`).expect(200)).body.records;
  }

  async function dataTableExists(tableId: string): Promise<boolean> {
    const { rows } = await app
      .get<Pool>(PG_POOL)
      .query(`SELECT to_regclass('data.' || quote_ident($1)) IS NOT NULL AS found`, [tableId]);
    return rows[0].found;
  }

  it('starts a table with a Name field and its own Postgres table', async () => {
    const table = await newTable();
    expect(table.name).toMatchObject({ name: 'Name', type: 'TEXT', choices: [] });
    expect(await dataTableExists(table.id)).toBe(true);
    expect(await records(table.id)).toEqual([]);
  });

  it('stores and returns every field type unchanged', async () => {
    const { id, name } = await newTable();
    const price = await addField(id, { name: 'Price', type: 'NUMBER' });
    const due = await addField(id, { name: 'Due', type: 'DATE' });
    const done = await addField(id, { name: 'Done', type: 'CHECKBOX' });
    const status = await addField(id, {
      name: 'Status',
      type: 'SELECT',
      choices: [{ name: 'Active' }, { name: 'Closed' }],
    });
    const values = {
      [name.id]: `O'Brien "नमस्ते" 👋`,
      [price.id]: 0.1,
      [due.id]: '2026-03-01',
      [done.id]: true,
      [status.id]: status.choices[1]!.id,
    };
    const [created] = await addRecords(id, values, {});
    expect(created!.values).toEqual(values);

    const [first, second] = await records(id);
    expect(first!.values).toEqual(values);
    expect(second!.values).toEqual({
      [name.id]: null,
      [price.id]: null,
      [due.id]: null,
      [done.id]: false,
      [status.id]: null,
    });
  });

  it('adds a field to a table that already has records', async () => {
    const { id, name } = await newTable();
    await addRecords(id, { [name.id]: 'A' });
    const done = await addField(id, { name: 'Done', type: 'CHECKBOX' });
    expect((await records(id))[0]!.values).toEqual({ [name.id]: 'A', [done.id]: false });
  });

  it('updates only the given cells', async () => {
    const { id, name } = await newTable();
    const price = await addField(id, { name: 'Price', type: 'NUMBER' });
    const [record] = await addRecords(id, { [name.id]: 'A', [price.id]: 500 });
    const response = await owner
      .patch(`/api/tables/${id}/records`)
      .send({ records: [{ id: record!.id, values: { [price.id]: 650 } }] })
      .expect(200);
    expect(response.body[0].values).toEqual({ [name.id]: 'A', [price.id]: 650 });
    expect(await records(id)).toEqual(response.body);
  });

  it('changes nothing when one record of an update is missing or invalid', async () => {
    const { id, name } = await newTable();
    const [record] = await addRecords(id, { [name.id]: 'A' });
    const update = (other: object) =>
      owner.patch(`/api/tables/${id}/records`).send({
        records: [{ id: record!.id, values: { [name.id]: 'changed' } }, other],
      });
    await update({ id: 'rec_zzzzzzzzzzzzzzzz', values: { [name.id]: 'B' } }).expect(404);
    await update({ id: 'rec_zzzzzzzzzzzzzzzz', values: { [name.id]: 5 } }).expect(400);
    expect((await records(id))[0]!.values[name.id]).toBe('A');
  });

  it('deletes records, and repeating the request is harmless', async () => {
    const { id } = await newTable();
    const [first, second] = await addRecords(id, {}, {});
    const remove = () =>
      owner
        .post(`/api/tables/${id}/records/delete`)
        .send({ ids: [first!.id] })
        .expect(204);
    await remove();
    await remove();
    await owner
      .post(`/api/tables/${id}/records/delete`)
      .send({ ids: ['rec_zzzzzzzzzzzzzzzz'] })
      .expect(204);
    expect((await records(id)).map((record) => record.id)).toEqual([second!.id]);
  });

  it('restores deleted records in their old place with their values', async () => {
    const { id, name } = await newTable();
    const created = await addRecords(id, ...['A', 'B', 'C'].map((text) => ({ [name.id]: text })));
    const path = `/api/tables/${id}/records`;
    const ids = [created[0]!.id, created[1]!.id];
    await owner.post(`${path}/delete`).send({ ids }).expect(204);
    expect(await records(id)).toEqual([created[2]]);
    // A record in the trash cannot be edited.
    await owner
      .patch(path)
      .send({ records: [{ id: ids[0], values: { [name.id]: 'X' } }] })
      .expect(404);

    await stranger.post(`${path}/restore`).send({ ids }).expect(404);
    await owner
      .post(`${path}/restore`)
      .send({ ids: [...ids, 'rec_zzzzzzzzzzzzzzzz'] })
      .expect(404);
    await owner
      .post(`${path}/restore`)
      .send({ ids: ['rec_zzzzzzzzzzzzzzzz'] })
      .expect(404);
    expect(await records(id)).toHaveLength(1);
    await owner.post(`${path}/restore`).send({ ids }).expect(204);
    expect(await records(id)).toEqual(created);
  });

  it('saves the order and width of fields', async () => {
    const { id, name } = await newTable();
    const price = await addField(id, { name: 'Price', type: 'NUMBER' });
    const path = `/api/tables/${id}/field-order`;
    await owner
      .put(path)
      .send({ fieldIds: [price.id, name.id] })
      .expect(204);
    await owner.patch(`/api/fields/${price.id}`).send({ width: 320 }).expect(200);
    const table = await owner.get(`/api/tables/${id}`).expect(200);
    expect(table.body.fields.map((field: Field) => [field.id, field.width])).toEqual([
      [price.id, 320],
      [name.id, 200],
    ]);

    for (const fieldIds of [[price.id], [price.id, price.id], [price.id, 'fld_zzzzzzzzzzzzzzzz']]) {
      await owner.put(path).send({ fieldIds }).expect(409);
    }
    await stranger
      .put(path)
      .send({ fieldIds: [name.id, price.id] })
      .expect(404);
    await owner.patch(`/api/fields/${price.id}`).send({ width: 5 }).expect(400);
  });

  it('pages through records in the order they were added', async () => {
    const { id, name } = await newTable();
    const names = Array.from({ length: 25 }, (_, i) => `Row ${i}`);
    await addRecords(id, ...names.map((text) => ({ [name.id]: text })));

    const seen: unknown[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const query: string = cursor ? `&cursor=${cursor}` : '';
      const page = await owner.get(`/api/tables/${id}/records?limit=10${query}`).expect(200);
      seen.push(...page.body.records.map((record: TableRecord) => record.values[name.id]));
      cursor = page.body.nextCursor;
      pages++;
    } while (cursor);
    expect(seen).toEqual(names);
    expect(pages).toBe(3);
  });

  it('renames choices freely and clears the cells of a removed choice', async () => {
    const { id } = await newTable();
    const status = await addField(id, {
      name: 'Status',
      type: 'SELECT',
      choices: [{ name: 'Active' }, { name: 'Closed' }],
    });
    const [active, closed] = status.choices;
    await addRecords(id, { [status.id]: active!.id }, { [status.id]: closed!.id }, {});
    const updated = await owner
      .patch(`/api/fields/${status.id}`)
      .send({ choices: [{ id: active!.id, name: 'Live' }, { name: 'New' }] })
      .expect(200);
    expect(updated.body.choices).toEqual([
      { id: active!.id, name: 'Live' },
      { id: expect.stringMatching(/^opt_/), name: 'New' },
    ]);
    const cells = (await records(id)).map((record) => record.values[status.id]);
    expect(cells).toEqual([active!.id, null, null]);

    await owner
      .patch(`/api/fields/${status.id}`)
      .send({ choices: [{ id: 'opt_zzzzzzzzzzzzzzzz', name: 'X' }] })
      .expect(400);
  });

  it('deletes a field together with its values', async () => {
    const { id, name } = await newTable();
    const price = await addField(id, { name: 'Price', type: 'NUMBER' });
    await addRecords(id, { [name.id]: 'A', [price.id]: 5 });
    await owner.delete(`/api/fields/${price.id}`).expect(204);
    expect((await records(id))[0]!.values).toEqual({ [name.id]: 'A' });
  });

  it('treats SQL in names and values as plain text', async () => {
    const { id, name } = await newTable();
    const evil = `x"; DROP TABLE "user"; --`;
    const field = await addField(id, { name: evil, type: 'SELECT', choices: [{ name: evil }] });
    expect(field.name).toBe(evil);
    await addRecords(id, { [name.id]: `'); DROP SCHEMA data CASCADE; --` });
    await owner.patch(`/api/fields/${field.id}`).send({ choices: [] }).expect(200);
    expect(await records(id)).toHaveLength(1);
  });

  it.each([
    ['a taken name', { name: 'NAME', type: 'TEXT' }, 409],
    ['an unknown type', { name: 'X', type: 'MONEY' }, 400],
    ['choices on a text field', { name: 'X', type: 'TEXT', choices: [{ name: 'A' }] }, 400],
    [
      'repeated choices',
      { name: 'X', type: 'SELECT', choices: [{ name: 'A' }, { name: 'a' }] },
      400,
    ],
    ['a control character', { name: 'a\u0000b', type: 'TEXT' }, 400],
  ])('rejects a field with %s', async (_, body, status) => {
    const { id } = await newTable();
    await owner.post(`/api/tables/${id}/fields`).send(body).expect(status);
  });

  it('rejects bad record requests', async () => {
    const { id, name } = await newTable();
    const path = `/api/tables/${id}/records`;
    const many = Array.from({ length: 501 }, () => ({ values: {} }));
    await owner.post(path).send({ records: many }).expect(400);
    await owner.post(path).send({ records: [] }).expect(400);
    // System columns cannot be set.
    await owner
      .post(path)
      .send({ records: [{ values: { seq: 1 } }] })
      .expect(400);
    const wrong = await owner
      .post(path)
      .send({ records: [{ values: { [name.id]: 5 } }] })
      .expect(400);
    expect(wrong.body.message).toContain('Name:');
    await owner.get(`${path}?limit=501`).expect(400);
    await owner.get(`${path}?cursor=1%20OR%201=1`).expect(400);
    await owner.get('/api/tables/tbl_%00').expect(400);
  });

  it('takes large batches, also for tables with many fields', async () => {
    const { id, name } = await newTable();
    const fields: Field[] = [];
    for (let i = 0; i < 40; i++) {
      fields.push(await addField(id, { name: `F${i}`, type: 'NUMBER' }));
    }
    const numbers = Object.fromEntries(fields.map((field, i) => [field.id, i]));
    const rows = Array.from({ length: 500 }, (_, i) => ({ [name.id]: `Row ${i}`, ...numbers }));
    const created = await addRecords(id, ...rows);
    expect(created).toHaveLength(500);
    const stored = await records(id, '?limit=500');
    expect(stored.map(({ values }) => values[name.id])).toEqual(rows.map((row) => row[name.id]));
  });

  it('hides fields and records from other users', async () => {
    const { id, name } = await newTable();
    const [record] = await addRecords(id, { [name.id]: 'secret' });
    const path = `/api/tables/${id}`;
    const values = { [name.id]: 'hacked' };

    await stranger.get(path).expect(404);
    await stranger.post(`/api/bases/${baseId}/tables`).send({ name: 'X' }).expect(404);
    await stranger.post(`${path}/fields`).send({ name: 'X', type: 'TEXT' }).expect(404);
    await stranger.patch(`/api/fields/${name.id}`).send({ name: 'X' }).expect(404);
    await stranger.delete(`/api/fields/${name.id}`).expect(404);
    await stranger.get(`${path}/records`).expect(404);
    await stranger
      .post(`${path}/records`)
      .send({ records: [{ values }] })
      .expect(404);
    await stranger
      .patch(`${path}/records`)
      .send({ records: [{ id: record!.id, values }] })
      .expect(404);
    await stranger
      .post(`${path}/records/delete`)
      .send({ ids: [record!.id] })
      .expect(404);
    expect(await records(id)).toEqual([record]);
  });

  it('does not reach a record through another table', async () => {
    const [mine, other] = [await newTable(), await newTable()];
    const [record] = await addRecords(mine.id, { [mine.name.id]: 'A' });
    await owner
      .patch(`/api/tables/${other.id}/records`)
      .send({ records: [{ id: record!.id, values: { [other.name.id]: 'B' } }] })
      .expect(404);
    await owner.post(`/api/tables/${other.id}/records/delete`).send({ ids: [record!.id] });
    expect(await records(mine.id)).toEqual([record]);
  });

  it('keeps the records of a deleted table, but nobody can reach them', async () => {
    const { id, name } = await newTable();
    const [record] = await addRecords(id, { [name.id]: 'A' });
    await owner.delete(`/api/tables/${id}`).expect(204);
    expect(await dataTableExists(id)).toBe(true);
    await owner.get(`/api/tables/${id}`).expect(404);
    await owner.get(`/api/tables/${id}/records`).expect(404);
    await owner
      .post(`/api/tables/${id}/records`)
      .send({ records: [{ values: {} }] })
      .expect(404);
    await owner
      .post(`/api/tables/${id}/records/delete`)
      .send({ ids: [record!.id] })
      .expect(404);
    await owner.patch(`/api/fields/${name.id}`).send({ name: 'X' }).expect(404);
    await owner.delete(`/api/tables/${id}`).expect(404);
    const base = await owner.get(`/api/bases/${baseId}`).expect(200);
    expect(base.body.tables.map((table: { id: string }) => table.id)).not.toContain(id);
  });

  it('drops the Postgres tables when a workspace is deleted', async () => {
    const workspace = await owner.post('/api/workspaces').send({ name: 'Old' });
    const oldBase = await owner
      .post(`/api/workspaces/${workspace.body.id}/bases`)
      .send({ name: 'Old' });
    const inWorkspace = await newTable(oldBase.body.id);
    await owner.delete(`/api/workspaces/${workspace.body.id}`).expect(204);
    expect(await dataTableExists(inWorkspace.id)).toBe(false);
  });

  it('stays consistent when fields and records change at the same time', async () => {
    const { id, name } = await newTable();
    const responses = await Promise.all([
      ...Array.from({ length: 6 }, (_, i) =>
        owner.post(`/api/tables/${id}/fields`).send({ name: `F${i % 3}`, type: 'NUMBER' }),
      ),
      ...Array.from({ length: 10 }, (_, i) =>
        owner
          .post(`/api/tables/${id}/records`)
          .send({ records: [{ values: { [name.id]: `R${i}` } }] }),
      ),
    ]);
    const statuses = responses.map((response) => response.status);
    // Each name is created once and refused once; no record is lost.
    expect(statuses.slice(0, 6).toSorted((a, b) => a - b)).toEqual([201, 201, 201, 409, 409, 409]);
    expect(statuses.slice(6)).toEqual(Array(10).fill(201));
    expect(await records(id)).toHaveLength(10);
    const table = await owner.get(`/api/tables/${id}`).expect(200);
    expect(table.body.fields).toHaveLength(4);
  });
});
