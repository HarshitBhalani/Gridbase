import {
  FIELD_TYPES,
  isComputed,
  type ApiActivity,
  type ApiKeySummary,
  type CreatedApiKey,
} from '@gridbase/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Pool } from 'pg';
import { PG_POOL } from '../src/database/pg-pool.js';
import { apiClient, newBase } from './support/api-key.js';
import { newClient, signedInClient, startApp, type TestClient } from './support/app.js';

describe('public API', () => {
  let app: NestExpressApplication;
  let owner: TestClient;
  let base: Awaited<ReturnType<typeof newBase>>;
  let created: CreatedApiKey;
  let api: TestClient;
  let url: string;
  let records: string;

  beforeAll(async () => {
    app = await startApp();
    owner = await signedInClient(app);
    base = await newBase(owner);
    const fields = `tables/${base.tableId}/fields`;
    await base.send(fields, { name: 'Price', type: 'NUMBER' });
    await base.send(fields, {
      name: 'Status',
      type: 'SELECT',
      choices: [{ name: 'Open' }, { name: 'Closed' }],
    });
    created = await base.newKey();
    api = apiClient(app, created.key);
    url = `/api/v1/bases/${base.baseId}`;
    records = `${url}/tables/${base.tableId}/records`;
  });

  afterAll(async () => {
    await app.close();
  });

  const sql = (text: string, values: unknown[]) => app.get<Pool>(PG_POOL).query(text, values);

  it('describes the base, so that a program can find its tables and fields', async () => {
    const { body } = await api.get(url).expect(200);
    expect(body).toMatchObject({ id: base.baseId, name: 'CRM', tables: [{ name: 'Orders' }] });
    const [table] = body.tables;
    expect(table.fields[0]).toEqual({
      id: expect.stringMatching(/^fld_/),
      name: 'Name',
      type: 'TEXT',
      choices: [],
    });
    expect((await api.get(`${url}/tables/${base.tableId}`).expect(200)).body).toEqual(table);
  });

  it('creates, reads, changes and deletes records by field name', async () => {
    const values = { Name: 'Website', Price: 99.5, Status: 'open' };
    const made = await api
      .post(records)
      .send({ records: [{ values }, { values: { Name: 'Shop' } }] })
      .expect(201);
    const [first, second] = made.body;
    expect(first.values).toEqual({ ...values, Status: 'Open' });
    expect(second.values).toEqual({ Name: 'Shop', Price: null, Status: null });
    expect((await api.get(`${records}/${first.id}`).expect(200)).body).toEqual(first);

    const changed = await api
      .patch(records)
      .send({ records: [{ id: first.id, values: { Status: 'Closed' } }] })
      .expect(200);
    expect(changed.body[0].values).toEqual({ ...values, Status: 'Closed' });

    const found = await api
      .post(`${records}/query`)
      .send({
        filter: { conditions: [{ field: 'Status', operator: 'is', value: 'Closed' }] },
        sort: [{ field: 'Price', direction: 'desc' }],
      })
      .expect(200);
    expect(found.body.records).toEqual(changed.body);
    const searched = await api.get(`${records}?search=shop`).expect(200);
    expect(searched.body).toEqual({ records: [second], nextCursor: null, total: 1 });
    const page = await api.get(`${records}?limit=1`).expect(200);
    const rest = await api.get(`${records}?limit=1&cursor=${page.body.nextCursor}`).expect(200);
    expect([...page.body.records, ...rest.body.records].map(({ id }) => id)).toEqual([
      first.id,
      second.id,
    ]);

    await api
      .post(`${records}/delete`)
      .send({ ids: [first.id, second.id] })
      .expect(204);
    await api.get(`${records}/${first.id}`).expect(404);
  });

  it('works with IDs too, which survive renaming', async () => {
    const [name, , status] = (await api.get(`${url}/tables/${base.tableId}`)).body.fields;
    const values = { [name.id]: 'By ID', [status.id]: status.choices[1].id };
    const made = await api
      .post(`${records}?keys=id`)
      .send({ records: [{ values }] })
      .expect(201);
    expect(made.body[0].values).toMatchObject(values);
    const byName = await api.get(`${records}/${made.body[0].id}`).expect(200);
    expect(byName.body.values).toMatchObject({ Name: 'By ID', Status: 'Closed' });

    const twice = { values: { Name: 'a', [name.id]: 'b' } };
    await api
      .post(records)
      .send({ records: [twice] })
      .expect(400);
  });

  it('explains what is wrong with a request', async () => {
    const post = (values: object) => api.post(records).send({ records: [{ values }] });
    expect((await post({ Colour: 'red' }).expect(400)).body.message).toBe('Unknown field: Colour');
    expect((await post({ Price: 'much' }).expect(400)).body.message).toContain('Price:');
    expect((await post({ Status: 'Lost' }).expect(400)).body.message).toBe(
      'Status: Unknown choice',
    );
    await api.get(`${records}?limit=101`).expect(400);
    await api.get(`${records}?unknown=1`).expect(400);
    const many = Array.from({ length: 51 }, () => ({ values: {} }));
    await api.post(records).send({ records: many }).expect(400);
    const ids = Array.from({ length: 51 }, (_, i) => `rec_${String(i).padStart(16, '0')}`);
    await api.post(`${records}/delete`).send({ ids }).expect(400);
    await api
      .post(records)
      .send({ records: [{ values: { Name: 'x'.repeat(1_100_000) } }] })
      .expect(413);
  });

  it('knows all field types', async () => {
    const own = await newBase(owner);
    const { send, tableId } = own;
    const field = (body: object) => send(`tables/${tableId}/fields`, body);
    const money = { format: 'currency', currency: 'EUR', decimals: 2 };
    const price = await field({ name: 'Price', type: 'NUMBER', options: money });
    const choices = [{ name: 'Web' }, { name: 'Print, large' }];
    await field({ name: 'Tags', type: 'MULTISELECT', choices });
    await field({ name: 'At', type: 'DATETIME' });
    await field({ name: 'Person', type: 'USER' });
    const part = await field({ name: 'Part of', type: 'LINK', options: { tableId } });
    const of = { linkId: part.id, sourceId: price.id };
    await field({ name: 'Prices', type: 'LOOKUP', options: of });
    await field({ name: 'Total', type: 'ROLLUP', options: { ...of, calculation: 'sum' } });
    await field({ name: 'No.', type: 'AUTONUMBER' });
    await field({ name: 'By', type: 'CREATED_BY' });
    const key = await own.newKey();
    const program = apiClient(app, key.key);
    const table = `/api/v1/bases/${own.baseId}/tables/${tableId}`;
    const path = `${table}/records`;

    const { body: described } = await program.get(table).expect(200);
    const about = (name: string) =>
      described.fields.find((one: { name: string }) => one.name === name);
    expect(about('Price')).toMatchObject({ type: 'NUMBER', ...money });
    expect(about('Price')).not.toHaveProperty('readOnly');
    expect(about('Part of')).toMatchObject({ type: 'LINK', linkedTableId: tableId });
    expect(about('Total')).toMatchObject({ readOnly: true, resultType: 'NUMBER', ...money });

    const create = (...values: object[]) =>
      program.post(path).send({ records: values.map((item) => ({ values: item })) });
    const userId = (await owner.get('/api/auth/get-session')).body.user.id as string;
    const [set] = (await create({ Name: 'Set', Price: 12.5 }).expect(201)).body;
    const [chair] = (
      await create({
        Name: 'Chair',
        Tags: ['print, large', 'Web'],
        At: '2026-12-31T10:30:00+01:00',
        Person: userId,
        'Part of': [set.id],
      }).expect(201)
    ).body;
    expect(chair.values).toMatchObject({
      Tags: ['Print, large', 'Web'],
      At: '2026-12-31T09:30:00.000Z',
      Person: { id: userId, name: expect.any(String) },
      'Part of': [{ id: set.id, name: 'Set' }],
      Prices: [12.5],
      Total: 12.5,
      'No.': 2,
      By: { id: key.id, name: 'Website (API)' },
    });
    // What was read can be sent back.
    const { Tags, At, Person, 'Part of': link } = chair.values;
    await create({ Tags, At, Person, 'Part of': link }).expect(201);

    await program
      .patch(path)
      .send({ records: [{ id: chair.id, values: { Name: 'Armchair' } }] })
      .expect(200);

    const refusals: [object, RegExp][] = [
      [{ Total: 5 }, /^Total: .*(works|worked) .*out/],
      [{ Tags: ['Radio'] }, /^Tags: Unknown choice/],
      [{ 'Part of': ['rec_0000000000000000'] }, /./],
    ];
    for (const [values, message] of refusals) {
      expect((await create(values).expect(400)).body.message).toMatch(message);
    }

    const find = async (field: string, operator: string, value?: unknown) => {
      const filter = { conditions: [{ field, operator, value }] };
      const { body } = await program
        .post(`${path}/query`)
        .send({ filter, sort: [{ field: 'No.' }] });
      return (
        (body.records as { values: Record<string, unknown> }[] | undefined)?.map(
          ({ values }) => values['No.'],
        ) ?? body.message
      );
    };
    expect(await find('Tags', 'contains', 'web')).toEqual([2, 3]);
    expect(await find('Total', 'gt', 12)).toEqual([2, 3]);
    expect(await find('Part of', 'is', set.id)).toEqual([2, 3]);
    expect(await find('At', 'isEmpty')).toEqual([1]);
    expect(await find('Tags', 'gt', 1)).toMatch(/does not work/);

    const { rows } = await sql(`SELECT DISTINCT "by" FROM record_change WHERE "tableId" = $1`, [
      tableId,
    ]);
    expect(rows).toEqual([{ by: key.id }]);
  });

  it('refuses requests without a working key', async () => {
    const answer = await newClient(app).get(url).expect(401);
    expect(answer.headers['www-authenticate']).toBe('Bearer');
    // A login is not enough, so a website cannot use a visitor's cookies here.
    await owner.get(url).expect(401);
    await apiClient(app, 'wrong').get(url).expect(401);
    await apiClient(
      app,
      created.key.replace(/.$/, (c) => (c === '0' ? '1' : '0')),
    )
      .get(url)
      .expect(401);

    const expired = await base.newKey({ expiresInDays: 1 });
    await apiClient(app, expired.key).get(url).expect(200);
    await sql(`UPDATE api_key SET "expiresAt" = now() - interval '1 second' WHERE id = $1`, [
      expired.id,
    ]);
    const late = await apiClient(app, expired.key).get(url).expect(401);
    expect(late.body.message).toContain('expired');

    const revoked = await base.newKey();
    await apiClient(app, revoked.key).get(url).expect(200);
    await owner.delete(`/api/api-keys/${revoked.id}`).expect(204);
    await apiClient(app, revoked.key).get(url).expect(401);
  });

  it('keeps a key inside its base', async () => {
    const other = await newBase(owner);
    await api.get(`/api/v1/bases/${other.baseId}`).expect(404);
    await api.get(`/api/v1/bases/${other.baseId}/tables/${other.tableId}/records`).expect(404);
    // Its own base, with a table of another base of the same owner.
    const foreign = `${url}/tables/${other.tableId}`;
    await api.get(foreign).expect(404);
    await api.get(`${foreign}/records`).expect(404);
    await api
      .post(`${foreign}/records`)
      .send({ records: [{ values: {} }] })
      .expect(404);
    await api
      .post(`${foreign}/records/delete`)
      .send({ ids: ['rec_0000000000000000'] })
      .expect(404);
    // A key opens nothing outside the public API.
    await api.get(`/api/bases/${base.baseId}`).expect(401);
    await api.get(`/api/bases/${base.baseId}/api-keys`).expect(401);
  });

  it('lets a read-only key read but not write', async () => {
    const reader = apiClient(app, (await base.newKey({ access: 'READ' })).key);
    await reader.get(url).expect(200);
    await reader.get(records).expect(200);
    await reader.post(`${records}/query`).send({}).expect(200);
    await reader
      .post(records)
      .send({ records: [{ values: {} }] })
      .expect(403);
    await reader
      .patch(records)
      .send({ records: [{ id: 'rec_0000000000000000', values: {} }] })
      .expect(403);
    await reader
      .post(`${records}/delete`)
      .send({ ids: ['rec_0000000000000000'] })
      .expect(403);
  });

  it('shows a key once and stores only its hash', async () => {
    expect(created.key).toMatch(/^gbk_[0-9a-f]{64}$/);
    const list = await owner.get(`/api/bases/${base.baseId}/api-keys`).expect(200);
    const listed = (list.body as ApiKeySummary[]).find(({ id }) => id === created.id)!;
    expect(created.key.startsWith(listed.hint)).toBe(true);
    expect(list.text).not.toContain(created.key);
    const { rows } = await sql('SELECT * FROM api_key WHERE id = $1', [created.id]);
    expect(JSON.stringify(rows)).not.toContain(created.key);
  });

  it('hides keys and activity from other users, and lets only owners manage them', async () => {
    const other = await signedInClient(app);
    const keys = `/api/bases/${base.baseId}/api-keys`;
    const input = { name: 'X', access: 'READ', expiresInDays: null };
    const attempts = () => [
      other.get(keys),
      other.post(keys).send(input),
      other.delete(`/api/api-keys/${created.id}`),
      other.get(`/api/bases/${base.baseId}/api-activity`),
    ];
    for (const attempt of attempts()) await attempt.expect(404);
    await sql(
      `INSERT INTO workspace_member ("workspaceId", "userId", role)
       SELECT $1, id, 'CREATOR' FROM "user" WHERE email = $2`,
      [base.workspaceId, other.email],
    );
    for (const attempt of attempts()) await attempt.expect(403);
  });

  it('logs requests without their search words', async () => {
    const key = await base.newKey({ access: 'READ' });
    const client = apiClient(app, key.key);
    await client.get(`${records}?search=secret`).expect(200);
    await client.get(`${url}/tables/tbl_0000000000000000`).expect(404);
    await client.post(records).send({}).expect(403);

    await expect
      .poll(
        async () => {
          const { body } = await owner.get(`/api/bases/${base.baseId}/api-activity`).expect(200);
          return (body as ApiActivity).requests
            .filter(({ keyId }) => keyId === key.id)
            .map(({ method, path, status }) => [method, path, status]);
        },
        { timeout: 5000 },
      )
      .toEqual([
        ['POST', records, 403],
        ['GET', `${url}/tables/tbl_0000000000000000`, 404],
        ['GET', records, 200],
      ]);
    const { body } = await owner.get(`/api/bases/${base.baseId}/api-keys`).expect(200);
    const used = (body as ApiKeySummary[]).find(({ id }) => id === key.id)!;
    expect(used.lastUsedAt).not.toBeNull();
  });

  it('publishes documentation for the public API only', async () => {
    await newClient(app).get('/api/v1/docs/').expect(200);
    const { body, text } = await newClient(app).get('/api/v1/openapi.json').expect(200);
    const prefix = '/api/v1/bases/{baseId}';
    expect(Object.keys(body.paths)).toEqual([
      prefix,
      `${prefix}/tables/{tableId}`,
      `${prefix}/tables/{tableId}/records`,
      `${prefix}/tables/{tableId}/records/query`,
      `${prefix}/tables/{tableId}/records/{recordId}`,
      `${prefix}/tables/{tableId}/records/delete`,
      `${prefix}/tables/{tableId}/files`,
    ]);
    const create = body.paths[`${prefix}/tables/{tableId}/records`].post;
    expect(create.requestBody.content['application/json'].schema.properties).toHaveProperty(
      'records',
    );
    expect(create.responses['201'].content['application/json'].schema.type).toBe('array');
    expect(text).not.toContain('api-keys');
    const about = body.info.description as string;
    for (const type of FIELD_TYPES) {
      const row = about.split('\n').find((line) => line.startsWith(`| \`${type}\` |`))!;
      expect(row.includes('**Read-only.**')).toBe(isComputed(type));
    }
  });
});
