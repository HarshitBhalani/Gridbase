import type { CellValue, Field, TableDetail, TableRecord } from '@gridbase/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Pool } from 'pg';
import { PG_POOL } from '../src/database/pg-pool.js';
import { newBase } from './support/api-key.js';
import { signedInClient, startApp, type TestClient } from './support/app.js';

/** Clients with projects, which have hours and a price per hour. */
describe('linked records and computed fields', () => {
  let app: NestExpressApplication;
  let owner: TestClient;
  let baseId: string;
  let clients: string;
  let projects: string;
  let client: Field;
  let project: Field;

  beforeAll(async () => {
    app = await startApp();
    owner = await signedInClient(app);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    const base = await newBase(owner);
    baseId = base.baseId;
    clients = base.tableId;
    await owner.patch(`/api/tables/${clients}`).send({ name: 'Clients' }).expect(200);
    projects = (await base.send(`bases/${baseId}/tables`, { name: 'Projects' })).id;
    [client] = (await detail(clients)).fields as [Field];
    [project] = (await detail(projects)).fields as [Field];
  });

  const detail = async (id: string): Promise<TableDetail> =>
    (await owner.get(`/api/tables/${id}`).expect(200)).body;
  const tryField = (tableId: string, body: object) =>
    owner.post(`/api/tables/${tableId}/fields`).send(body);
  const field = async (tableId: string, body: object): Promise<Field> => {
    const response = await tryField(tableId, body);
    expect(response.body).toMatchObject({ id: expect.any(String) });
    return response.body;
  };
  const tryUpdate = (tableId: string, id: string, values: object) =>
    owner.patch(`/api/tables/${tableId}/records`).send({ records: [{ id, values }] });
  const update = async (tableId: string, id: string, values: object): Promise<TableRecord> =>
    (await tryUpdate(tableId, id, values).expect(200)).body[0];
  const add = async (tableId: string, ...values: object[]): Promise<TableRecord[]> =>
    (
      await owner
        .post(`/api/tables/${tableId}/records`)
        .send({ records: values.map((item) => ({ values: item })) })
        .expect(201)
    ).body;
  const query = async (tableId: string, body: object = {}): Promise<TableRecord[]> =>
    (await owner.post(`/api/tables/${tableId}/records/query`).send(body).expect(200)).body.records;
  const cells = async (tableId: string, { id }: Field, body?: object): Promise<CellValue[]> =>
    (await query(tableId, body)).map((record) => record.values[id]!);
  const names = async (tableId: string, link: Field) =>
    (await cells(tableId, link)).map((value) =>
      ((value ?? []) as { name: string }[]).map(({ name }) => name),
    );

  /** A LINK field in projects, and its other side in clients. */
  async function linked(options: object = {}) {
    const link = await field(projects, {
      name: 'Client',
      type: 'LINK',
      options: { tableId: clients, ...options },
    });
    const inverse = (await detail(clients)).fields.at(-1)!;
    return { link, inverse };
  }

  it('shows links from both sides', async () => {
    const { link, inverse } = await linked();
    expect(link).toMatchObject({ type: 'LINK', options: { tableId: clients } });
    expect(inverse).toMatchObject({
      name: 'Projects',
      type: 'LINK',
      options: { tableId: projects, inverseId: link.id },
    });

    const [acme, bolt] = await add(clients, { [client.id]: 'Acme' }, { [client.id]: 'Bolt' });
    const [site, shop] = await add(
      projects,
      { [project.id]: 'Site', [link.id]: [{ id: bolt!.id }, { id: acme!.id }] },
      { [project.id]: 'Shop' },
    );
    // In the order in which they were linked.
    expect(site!.values[link.id]).toEqual([
      { id: bolt!.id, name: 'Bolt' },
      { id: acme!.id, name: 'Acme' },
    ]);
    expect(shop!.values[link.id]).toBeNull();
    expect(await names(clients, inverse)).toEqual([['Site'], ['Site']]);

    // Another order is kept, for example when a removed link comes back in its old place.
    await update(projects, site!.id, { [link.id]: [{ id: acme!.id }] });
    for (const order of [
      [bolt, acme],
      [acme, bolt],
    ]) {
      const ids = order.map((record) => ({ id: record!.id }));
      const { values } = await update(projects, site!.id, { [link.id]: ids });
      expect(values[link.id]).toMatchObject(ids);
    }

    // From the other side.
    const changed = await update(clients, acme!.id, { [inverse.id]: [{ id: shop!.id }] });
    expect(changed.values[inverse.id]).toEqual([{ id: shop!.id, name: 'Shop' }]);
    expect(await names(projects, link)).toEqual([['Bolt'], ['Acme']]);
    await update(projects, site!.id, { [link.id]: null });
    expect(await names(clients, inverse)).toEqual([['Shop'], []]);

    // Renamed records are shown with their new name, those without one have a stand-in.
    await update(clients, acme!.id, { [client.id]: 'Acme Ltd' });
    expect(await names(projects, link)).toEqual([[], ['Acme Ltd']]);
    await update(clients, acme!.id, { [client.id]: '' });
    expect(await names(projects, link)).toEqual([[], ['Unnamed record']]);
  });

  it('keeps one record per cell where that is wanted', async () => {
    const { link, inverse } = await linked({ single: true });
    const [acme, bolt] = await add(clients, { [client.id]: 'Acme' }, { [client.id]: 'Bolt' });
    const both = [{ id: acme!.id }, { id: bolt!.id }];
    const refused = await tryUpdate(clients, acme!.id, { [client.id]: 'X' }).expect(200);
    expect(refused.body).toHaveLength(1);
    const [site, shop] = await add(
      projects,
      { [project.id]: 'Site', [link.id]: [both[0]] },
      { [project.id]: 'Shop' },
    );
    await tryUpdate(projects, site!.id, { [link.id]: both }).expect(400);

    // A project that is given to another client leaves the one before.
    await update(clients, bolt!.id, { [inverse.id]: [{ id: site!.id }, { id: shop!.id }] });
    expect(await names(clients, inverse)).toEqual([[], ['Site', 'Shop']]);
    expect((await names(projects, link)).flat()).toEqual(['Bolt', 'Bolt']);

    // Also when many ask at once.
    const requests = Array.from({ length: 8 }, (_, index) =>
      tryUpdate(clients, both[index % 2]!.id, { [inverse.id]: [{ id: site!.id }] }),
    );
    for (const { status } of await Promise.all(requests)) expect(status).toBe(200);
    expect((await names(projects, link))[0]).toHaveLength(1);
  });

  it('hides records in the trash, and links them again when they come back', async () => {
    const { link, inverse } = await linked();
    const [acme, bolt] = await add(clients, { [client.id]: 'Acme' }, { [client.id]: 'Bolt' });
    const [site] = await add(projects, {
      [project.id]: 'Site',
      [link.id]: [{ id: acme!.id }, { id: bolt!.id }],
    });
    const ids = { ids: [acme!.id] };
    await owner.post(`/api/tables/${clients}/records/delete`).send(ids).expect(204);
    expect(await names(projects, link)).toEqual([['Bolt']]);
    await tryUpdate(projects, site!.id, { [link.id]: [{ id: acme!.id }] }).expect(400);
    // Saving what is shown does not cut the hidden link.
    await update(projects, site!.id, { [link.id]: [{ id: bolt!.id }] });
    await owner.post(`/api/tables/${clients}/records/restore`).send(ids).expect(204);
    expect(await names(projects, link)).toEqual([['Acme', 'Bolt']]);

    // A LINK field goes to the trash with its other side, and disappears with the other table.
    await owner.delete(`/api/tables/${clients}`).expect(204);
    expect((await detail(projects)).fields).toHaveLength(1);
    const again = await tryField(projects, { name: 'client', type: 'TEXT' }).expect(409);
    expect(again.body.message).toMatch(/hidden/);
    await app.get<Pool>(PG_POOL).query(`UPDATE "table" SET "deletedAt" = null`);
    expect(await names(projects, link)).toEqual([['Acme', 'Bolt']]);
    await owner.delete(`/api/fields/${inverse.id}`).expect(204);
    expect((await detail(projects)).fields).toHaveLength(1);
    expect((await detail(clients)).fields).toHaveLength(1);
  });

  it('links a table with itself', async () => {
    const parent = await field(projects, {
      name: 'Part of',
      type: 'LINK',
      options: { tableId: projects, single: true },
      inverseName: 'Parts',
    });
    const parts = (await detail(projects)).fields.at(-1)!;
    expect(parts.name).toBe('Parts');
    const [site] = await add(projects, { [project.id]: 'Site' });
    const [menu] = await add(projects, { [project.id]: 'Menu', [parent.id]: [{ id: site!.id }] });
    await add(projects, { [project.id]: 'Entry', [parent.id]: [{ id: menu!.id }] });
    expect(await names(projects, parts)).toEqual([['Menu'], ['Entry'], []]);

    const lookup = { type: 'LOOKUP', options: { linkId: parent.id, sourceId: parent.id } };
    const above = await field(projects, { name: 'Part of part', ...lookup });
    expect(await cells(projects, above)).toEqual([null, null, ['Site']]);
  });

  it('checks what is linked', async () => {
    const { link } = await linked();
    const [site] = await add(projects, {});
    const missing = { [link.id]: [{ id: 'rec_zzzzzzzzzzzzzzzz' }] };
    await tryUpdate(projects, site!.id, missing).expect(400);
    // A record of the wrong table.
    await tryUpdate(projects, site!.id, { [link.id]: [{ id: site!.id }] }).expect(400);

    const other = await newBase(owner);
    const stranger = await signedInClient(app);
    const foreign = await newBase(stranger);
    for (const tableId of [other.tableId, foreign.tableId, 'tbl_zzzzzzzzzzzzzzzz']) {
      await tryField(projects, { name: 'X', type: 'LINK', options: { tableId } }).expect(404);
    }
    await tryField(projects, { name: 'X', type: 'LINK' }).expect(400);
    const options = { tableId: other.tableId };
    await owner.patch(`/api/fields/${link.id}`).send({ options }).expect(400);
    const single = { tableId: clients, single: true };
    const updated = await owner.patch(`/api/fields/${link.id}`).send({ options: single });
    expect(updated.body.options).toEqual({ ...single, inverseId: link.options.inverseId });
  });

  /** Two clients. The first has two projects of 10 × 20 and 2.5 × 40, the second has none. */
  async function filled() {
    const { link, inverse } = await linked({ single: true });
    const number = (name: string, options = {}) =>
      field(projects, { name, type: 'NUMBER', options });
    const hours = await number('Hours');
    const rate = await number('Rate', { format: 'currency', currency: 'INR', decimals: 2 });
    const total = await field(projects, {
      name: 'Total',
      type: 'FORMULA',
      options: { formula: '{Hours} * {rate}', format: 'currency', currency: 'INR' },
    });
    const [acme] = await add(clients, { [client.id]: 'Acme' }, { [client.id]: 'Bolt' });
    const row = (name: string, h: number, r: number) => ({
      [project.id]: name,
      [hours.id]: h,
      [rate.id]: r,
      [link.id]: [{ id: acme!.id }],
    });
    const [site] = await add(projects, row('Site', 10, 20), row('Shop', 2.5, 40));
    return { link, inverse, hours, rate, total, acme: acme!, site: site! };
  }

  it('looks up and calculates with linked records', async () => {
    const { inverse, hours, rate, total, link, site } = await filled();
    expect(total.result).toEqual({
      type: 'NUMBER',
      options: { format: 'currency', currency: 'INR' },
    });
    // Kept by ID, so fields can be renamed.
    expect(total.options.formula).toBe(`{${hours.id}} * {${rate.id}}`);
    expect(await cells(projects, total)).toEqual([200, 100]);

    const rollup = (calculation: string, source?: Field) =>
      field(clients, {
        name: `${calculation} ${source?.name}`,
        type: 'ROLLUP',
        options: { linkId: inverse.id, sourceId: source?.id, calculation },
      });
    const [count, sum, average, max] = [
      await rollup('count'),
      await rollup('sum', total),
      await rollup('average', hours),
      await rollup('max', rate),
    ];
    expect(sum.result?.options).toEqual(total.result?.options);
    expect(await cells(clients, count)).toEqual([2, 0]);
    expect(await cells(clients, sum)).toEqual([300, 0]);
    expect(await cells(clients, average)).toEqual([6.25, null]);
    expect(await cells(clients, max)).toEqual([40, null]);

    const hoursOf = await field(clients, {
      name: 'Hours each',
      type: 'LOOKUP',
      options: { linkId: inverse.id, sourceId: hours.id },
    });
    expect(await cells(clients, hoursOf)).toEqual([[10, 2.5], null]);

    // A formula on top of a rollup, and back in the first table.
    const share = await field(clients, {
      name: 'With tax',
      type: 'FORMULA',
      options: { formula: `IF({sum Total} > 0, {sum Total} * 1.18, BLANK())` },
    });
    expect(await cells(clients, share)).toEqual([354, null]);
    const back = await field(projects, {
      name: 'Client total',
      type: 'LOOKUP',
      options: { linkId: link.id, sourceId: share.id },
    });
    expect(await cells(projects, back)).toEqual([[354], [354]]);

    // Everything is worked out again after a change.
    const changed = await update(projects, site.id, { [hours.id]: 0 });
    expect(changed.values).toMatchObject({ [total.id]: 0, [back.id]: [118] });
    expect(await cells(clients, sum)).toEqual([100, 0]);
  });

  it('filters, sorts and searches by all of them', async () => {
    const { inverse, link, total, acme } = await filled();
    await add(projects, { [project.id]: 'Idea' });
    const found = async (tableId: string, body: object) => {
      const [first] = (await detail(tableId)).fields;
      return cells(tableId, first!, body);
    };
    const where = (one: Field, operator: string, value?: unknown) => ({
      filter: { conditions: [{ fieldId: one.id, operator, value }] },
    });
    expect(await found(projects, where(total, 'gt', 100))).toEqual(['Site']);
    expect(await found(projects, where(total, 'is', 100))).toEqual(['Shop']);
    expect(await found(projects, where(total, 'isEmpty'))).toEqual(['Idea']);
    expect(await found(projects, where(link, 'is', acme.id))).toEqual(['Site', 'Shop']);
    expect(await found(projects, where(link, 'isNot', acme.id))).toEqual(['Idea']);
    expect(await found(projects, where(link, 'contains', 'ACM'))).toEqual(['Site', 'Shop']);
    expect(await found(projects, where(link, 'isEmpty'))).toEqual(['Idea']);
    expect(await found(clients, where(inverse, 'isNotEmpty'))).toEqual(['Acme']);
    expect(await found(projects, { search: 'acme' })).toEqual(['Site', 'Shop']);
    expect(await found(clients, { search: 'shop' })).toEqual(['Acme']);
    const by = (one: Field, direction = 'asc') => ({ sort: [{ fieldId: one.id, direction }] });
    expect(await found(projects, by(total))).toEqual(['Shop', 'Site', 'Idea']);
    expect(await found(projects, by(link, 'desc'))).toEqual(['Site', 'Shop', 'Idea']);
    await owner
      .post(`/api/tables/${projects}/records/query`)
      .send(where(total, 'contains', '1'))
      .expect(400);

    // Page by page, also with numbers that have no end.
    const third = await field(projects, {
      name: 'Third',
      type: 'FORMULA',
      options: { formula: `{Total} / 3` },
    });
    const sort = [{ fieldId: third.id }, { fieldId: link.id }];
    const seen: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await owner
        .post(`/api/tables/${projects}/records/query`)
        .send({ sort, limit: 1, cursor })
        .expect(200);
      seen.push(...page.body.records.map((record: TableRecord) => record.values[project.id]));
      cursor = page.body.nextCursor ?? undefined;
    } while (cursor);
    // An empty cell counts as 0 in a calculation.
    expect(seen).toEqual(['Idea', 'Shop', 'Site']);
  });

  it('refuses computed fields that cannot work', async () => {
    const { inverse, hours, link, total } = await filled();
    const refused = async (tableId: string, type: string, options: object) =>
      (await tryField(tableId, { name: 'X', type, options }).expect(400)).body.message as string;
    expect(await refused(projects, 'FORMULA', { formula: '{Prise} * 2' })).toMatch(/Prise/);
    expect(await refused(projects, 'FORMULA', { formula: 'SUM(' })).toBeTruthy();
    expect(await refused(projects, 'FORMULA', {})).toBeTruthy();
    // A link of another table, a field of the wrong table, and names instead of numbers.
    const sum = { calculation: 'sum' };
    const of = (linkId: string, sourceId: string) => ({ linkId, sourceId });
    await refused(clients, 'ROLLUP', { ...sum, ...of(link.id, hours.id) });
    await refused(clients, 'ROLLUP', { ...sum, ...of(inverse.id, client.id) });
    const text = await refused(clients, 'ROLLUP', { ...sum, ...of(inverse.id, project.id) });
    expect(text).toMatch(/numbers/);
    await refused(clients, 'LOOKUP', { linkId: inverse.id });

    // Not in a circle, neither directly nor through another table.
    const change = (id: string, options: object) =>
      owner.patch(`/api/fields/${id}`).send({ options });
    expect((await change(total.id, { formula: '{Total} + 1' }).expect(400)).body.message).toMatch(
      /circle/,
    );
    const all = await field(clients, {
      name: 'All',
      type: 'ROLLUP',
      options: { ...sum, ...of(inverse.id, total.id) },
    });
    const back = await field(projects, {
      name: 'Back',
      type: 'ROLLUP',
      options: { ...sum, ...of(link.id, all.id) },
    });
    await change(total.id, { formula: `{Hours} + {Back}` }).expect(400);
    expect(await cells(projects, back)).toEqual([300, 300]);
    // Nobody can write into them.
    const [record] = await query(projects);
    await tryUpdate(projects, record!.id, { [total.id]: 5 }).expect(400);
  });

  it('says why a field stopped working, and leaves its cells empty', async () => {
    const { inverse, hours, total } = await filled();
    const sum = await field(clients, {
      name: 'Sum',
      type: 'ROLLUP',
      options: { linkId: inverse.id, sourceId: total.id, calculation: 'sum' },
    });
    await owner.delete(`/api/fields/${hours.id}`).expect(204);
    const problem = async (tableId: string, { id }: Field) =>
      (await detail(tableId)).fields.find((one) => one.id === id)!.result?.problem;
    expect(await problem(projects, total)).toMatch(/deleted/);
    expect(await problem(clients, sum)).toMatch(/"Total" does not work/);
    expect(await cells(projects, total)).toEqual([null, null]);
    expect(await cells(clients, sum)).toEqual([null, null]);
    // It can still be renamed, and repaired.
    await owner.patch(`/api/fields/${total.id}`).send({ name: 'Sum of all' }).expect(200);
    await owner
      .patch(`/api/fields/${total.id}`)
      .send({ options: { formula: '{Rate} * 2' } })
      .expect(200);
    expect(await cells(clients, sum)).toEqual([120, 0]);
  });

  it('limits how much fields can build on each other', async () => {
    await linked();
    let last = await field(projects, {
      name: 'F0',
      type: 'FORMULA',
      options: { formula: '1 + 1' },
    });
    let status = 201;
    for (let index = 1; status === 201 && index < 20; index++) {
      const options = { formula: `{${last.id}} + {F0}` };
      const response = await tryField(projects, { name: `F${index}`, type: 'FORMULA', options });
      ({ status } = response);
      if (status === 201) last = response.body;
      const doubled = { formula: `{${last.id}} + {F${index - 1}} + {F${index}}` };
      if (status === 201) {
        const more = await tryField(projects, {
          name: `G${index}`,
          type: 'FORMULA',
          options: doubled,
        });
        ({ status } = more);
        if (status === 201) last = more.body;
      }
    }
    expect(status).toBe(400);
    expect((await query(projects)).length).toBe(0);
  });

  it('stays usable when the names of records lead in a circle', async () => {
    const { link, inverse } = await linked();
    const [acme] = await add(clients, { [client.id]: 'Acme' });
    await add(projects, { [link.id]: [{ id: acme!.id }] });
    const first = async (tableId: string, id: string) => {
      const ids = (await detail(tableId)).fields.map((one) => one.id);
      await owner
        .put(`/api/tables/${tableId}/field-order`)
        .send({ fieldIds: [id, ...ids.filter((other) => other !== id)] })
        .expect(204);
    };
    await first(projects, link.id);
    await first(clients, inverse.id);
    expect(await names(projects, link)).toEqual([['Unnamed record']]);
    expect(await query(projects, { search: 'acme' })).toEqual([]);
  });

  it('knows who added and changed a record, and when', async () => {
    const types = ['AUTONUMBER', 'CREATED_AT', 'UPDATED_AT', 'CREATED_BY', 'UPDATED_BY', 'USER'];
    const fields: Field[] = [];
    for (const type of types) fields.push(await field(clients, { name: type, type }));
    const [number, createdAt, updatedAt, createdBy, updatedBy, person] = fields as [
      Field,
      Field,
      Field,
      Field,
      Field,
      Field,
    ];
    const [record] = await add(clients, { [client.id]: 'A' }, {});
    const me = record!.values[createdBy.id] as { id: string; name: string };
    expect(me).toEqual({ id: expect.any(String), name: 'Test' });
    expect(record!.values).toMatchObject({
      [number.id]: 1,
      [createdAt.id]: record!.createdAt,
      [updatedAt.id]: record!.createdAt,
      [updatedBy.id]: me,
      [person.id]: null,
    });
    const changed = await update(clients, record!.id, { [person.id]: { id: me.id } });
    expect(changed.values[person.id]).toEqual(me);
    expect(changed.values[updatedAt.id]).toBe(changed.updatedAt);
    expect(changed.updatedAt > record!.updatedAt).toBe(true);
    const filter = { conditions: [{ fieldId: person.id, operator: 'is', value: me.id }] };
    expect(await query(clients, { filter })).toHaveLength(1);
    expect(await query(clients, { search: 'test' })).toHaveLength(2);

    // Only people of the same workspace.
    const stranger = await signedInClient(app);
    const { user } = (await stranger.get('/api/auth/get-session')).body;
    await tryUpdate(clients, record!.id, { [person.id]: { id: user.id } }).expect(400);
  });

  it('takes lists of choices, times and ratings', async () => {
    const tags = await field(clients, {
      name: 'Tags',
      type: 'MULTISELECT',
      choices: [{ name: 'Big' }, { name: 'New' }, { name: 'Paid' }],
    });
    const [big, fresh, paid] = tags.choices.map(({ id }) => id);
    const met = await field(clients, { name: 'Met', type: 'DATETIME' });
    const stars = await field(clients, {
      name: 'Stars',
      type: 'NUMBER',
      options: { format: 'rating', max: 3 },
    });
    const [one, two] = await add(
      clients,
      { [tags.id]: [paid, big], [met.id]: '2026-05-01T09:30:00+05:30', [stars.id]: 3 },
      { [tags.id]: [fresh], [met.id]: '2026-05-02T00:00:00Z', [stars.id]: 0 },
      {},
    );
    expect(one!.values).toMatchObject({
      [tags.id]: [paid, big],
      [met.id]: '2026-05-01T04:00:00.000Z',
      [stars.id]: 3,
    });
    expect(two!.values[stars.id]).toBeNull();
    await tryUpdate(clients, one!.id, { [stars.id]: 4 }).expect(400);

    const count = async (one: Field, operator: string, value?: unknown) =>
      (await query(clients, { filter: { conditions: [{ fieldId: one.id, operator, value }] } }))
        .length;
    expect(await count(tags, 'contains', big)).toBe(1);
    expect(await count(tags, 'notContains', big)).toBe(2);
    expect(await count(tags, 'isEmpty')).toBe(1);
    expect(await count(met, 'lt', '2026-05-01T04:00:01Z')).toBe(1);
    expect(await count(met, 'gte', '2026-05-01T04:00:00.000Z')).toBe(2);
    expect(await query(clients, { search: 'PAI' })).toHaveLength(1);
    // Times are found as the reader sees them.
    const search = '01 09:30';
    expect(await query(clients, { search, timeZone: 'Asia/Calcutta' })).toHaveLength(1);
    expect(await query(clients, { search })).toHaveLength(0);
    expect(await query(clients, { search: '01 04:00' })).toHaveLength(1);
    await owner
      .post(`/api/tables/${clients}/records/query`)
      .send({ search, timeZone: 'Nowhere/City' })
      .expect(400);
    const within = { fieldId: met.id, from: '2026-05-03', to: '2026-05-04' };
    expect(await query(clients, { within })).toHaveLength(1);

    // A removed choice leaves the others alone.
    const kept = tags.choices.filter(({ id }) => id !== paid);
    await owner.patch(`/api/fields/${tags.id}`).send({ choices: kept }).expect(200);
    expect(await cells(clients, tags)).toEqual([[big], [fresh], null]);
    await owner
      .patch(`/api/fields/${tags.id}`)
      .send({ choices: kept.slice(1) })
      .expect(200);
    expect(await cells(clients, tags)).toEqual([null, [fresh], null]);
  });

  it('cuts what a few short formulas and links could blow up', async () => {
    const long = `REPLACE("${'a'.repeat(1000)}", "a", "${'b'.repeat(1000)}")`;
    const blown: Field[] = [];
    for (const name of ['A', 'B', 'C']) {
      blown.push(await field(projects, { name, type: 'FORMULA', options: { formula: long } }));
    }
    const { link } = await linked();
    const lookup = await field(projects, {
      name: 'Names',
      type: 'LOOKUP',
      options: { linkId: link.id, sourceId: client.id },
    });
    const some = await add(
      clients,
      ...Array.from({ length: 200 }, () => ({ [client.id]: 'c'.repeat(1000) })),
    );
    const all = some.map(({ id }) => ({ id }));
    await add(projects, { [link.id]: all }, ...Array.from({ length: 499 }, () => ({})));
    const [first] = await query(projects, { limit: 500 });
    // 10 million characters for 500 records with 4 such fields.
    for (const { id } of blown) expect(first!.values[id]).toHaveLength(5000);
    expect((first!.values[lookup.id] as string[]).map((text) => text.length)).toEqual([
      1000, 1000, 1000, 1000,
    ]);
    const [alone] = await query(projects, { limit: 1 });
    expect(alone!.values[blown[0]!.id]).toHaveLength(100_000);
    expect(alone!.values[lookup.id]).toHaveLength(200);
  });

  it('refuses calculations that get too long together', async () => {
    const numbers = Array.from({ length: 99 }, () => '1').join(', ');
    let formula = `SUM(${numbers})`;
    let last: Field | undefined;
    for (let step = 0; step < 9; step++) {
      last = await field(clients, { name: `F${step}`, type: 'FORMULA', options: { formula } });
      formula = `SUM(${numbers}) + {F${step}}`;
    }
    const { body } = await tryField(clients, {
      name: 'F9',
      type: 'FORMULA',
      options: { formula },
    }).expect(400);
    expect(body.message).toBe('It builds on too many or too long calculations');
    await add(clients, {});
    expect(await cells(clients, last!)).toEqual([891]);

    const sort = (await detail(clients)).fields
      .slice(-3)
      .map(({ id }) => ({ fieldId: id, direction: 'asc' }));
    await query(clients, { sort: sort.slice(1) });
    await owner.post(`/api/tables/${clients}/records/query`).send({ sort }).expect(400);
    const filter = {
      match: 'all',
      conditions: Array.from({ length: 20 }, () => ({
        fieldId: last!.id,
        operator: 'is',
        value: 891,
      })),
    };
    await owner.post(`/api/tables/${clients}/records/query`).send({ filter }).expect(400);
    filter.conditions.length = 15;
    expect(await query(clients, { filter })).toHaveLength(1);
  });

  it('opens only harmless addresses', async () => {
    const number = { label: 'Open', formula: '1 + 1' };
    await tryField(clients, { name: 'X', type: 'BUTTON', options: number }).expect(400);
    const button = await field(clients, {
      name: 'Open',
      type: 'BUTTON',
      options: { label: 'Open', formula: `{Name}` },
    });
    await add(
      clients,
      { [client.id]: 'https://example.com/a?b=c' },
      { [client.id]: 'javascript:alert(1)' },
      { [client.id]: ' https://example.com' },
      { [client.id]: 'MAILTO:a@example.com' },
    );
    expect(await cells(clients, button)).toEqual([
      'https://example.com/a?b=c',
      null,
      null,
      'MAILTO:a@example.com',
    ]);
  });

  it('writes down who changed what', async () => {
    const { link, acme } = await filled();
    const [record] = await query(projects);
    await update(projects, record!.id, { [project.id]: 'Website', [link.id]: [] });
    await update(projects, record!.id, { [project.id]: 'Website' });
    await owner
      .post(`/api/tables/${projects}/records/delete`)
      .send({ ids: [record!.id] })
      .expect(204);
    const { rows } = await app
      .get<Pool>(PG_POOL)
      .query(`SELECT action, by, cells FROM record_change WHERE "recordId" = $1 ORDER BY id`, [
        record!.id,
      ]);
    expect(rows).toEqual([
      {
        action: 'changed',
        by: expect.any(String),
        cells: [
          { fieldId: project.id, before: 'Site', after: 'Website' },
          { fieldId: link.id, before: 'Acme', after: null },
        ],
      },
      { action: 'deleted', by: rows[0].by, cells: [] },
    ]);
    expect(acme.values[client.id]).toBe('Acme');
  });
});
