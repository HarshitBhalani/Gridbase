import type { Field, RecordPage } from '@gridbase/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Pool } from 'pg';
import { PG_POOL } from '../src/database/pg-pool.js';
import { signedInClient, startApp, type TestClient } from './support/app.js';

describe('search, filter and sort', () => {
  let app: NestExpressApplication;
  let owner: TestClient;
  let tableId: string;
  let name: Field;
  let price: Field;
  let due: Field;
  let paid: Field;
  let status: Field;

  beforeAll(async () => {
    app = await startApp();
    owner = await signedInClient(app);
    const send = async (path: string, body: object) =>
      (await owner.post(`/api/${path}`).send(body).expect(201)).body;
    const workspace = await send('workspaces', { name: 'Agency' });
    const base = await send(`workspaces/${workspace.id}/bases`, { name: 'CRM' });
    tableId = (await send(`bases/${base.id}/tables`, { name: 'Orders' })).id;
    name = (await owner.get(`/api/tables/${tableId}`)).body.fields[0];
    const field = (body: object): Promise<Field> => send(`tables/${tableId}/fields`, body);
    price = await field({ name: 'Price', type: 'NUMBER' });
    due = await field({ name: 'Due', type: 'DATE' });
    paid = await field({ name: 'Paid', type: 'CHECKBOX' });
    status = await field({
      name: 'Status',
      type: 'SELECT',
      choices: [{ name: 'Open' }, { name: 'Closed' }, { name: 'Archived' }],
    });
    const row = (text: string | null, amount: number | null, date: string | null, choice = -1) => ({
      values: {
        [name.id]: text,
        [price.id]: amount,
        [due.id]: date,
        [paid.id]: amount === 20,
        [status.id]: status.choices[choice]?.id ?? null,
      },
    });
    await send(`tables/${tableId}/records`, {
      records: [
        row('Item 10', 20, '2026-05-01', 2),
        row('item 2', 5.5, '2026-01-31', 0),
        row('Zebra 100%', null, null, 1),
        row(null, -3, '2027-01-01', 0),
        row('apple_pie', 20, '2026-05-02'),
        row('Übung', 1000, null, 2),
      ],
    });
  });

  afterAll(async () => {
    await app.close();
  });

  const query = (body: object) => owner.post(`/api/tables/${tableId}/records/query`).send(body);

  async function names(body: object) {
    const page: RecordPage = (await query(body).expect(200)).body;
    expect(page.total).toBe(page.records.length);
    return page.records.map((record) => record.values[name.id]);
  }

  const where = (field: Field, operator: string, value?: unknown) =>
    names({ filter: { conditions: [{ fieldId: field.id, operator, value }] } });

  it('searches every field as it is shown', async () => {
    expect(await names({ search: 'ITEM' })).toEqual(['Item 10', 'item 2']);
    expect(await names({ search: 'übung' })).toEqual(['Übung']);
    expect(await names({ search: '5.5' })).toEqual(['item 2']);
    expect(await names({ search: '2026-05' })).toEqual(['Item 10', 'apple_pie']);
    expect(await names({ search: 'arch' })).toEqual(['Item 10', 'Übung']);
    expect(await names({ search: 'nothing like this' })).toEqual([]);
    expect(await names({ search: '  ' })).toHaveLength(6);
  });

  it('takes special characters literally', async () => {
    expect(await names({ search: '%' })).toEqual(['Zebra 100%']);
    expect(await names({ search: '_' })).toEqual(['apple_pie']);
    expect(await names({ search: '\\' })).toEqual([]);
    expect(await names({ search: `' OR 1=1 --` })).toEqual([]);
    expect(await where(name, 'is', 'apple%')).toEqual([]);
  });

  it('filters by every operator', async () => {
    expect(await where(name, 'contains', 'item')).toEqual(['Item 10', 'item 2']);
    expect(await where(name, 'notContains', 'e')).toEqual([null, 'Übung']);
    expect(await where(name, 'is', 'ITEM 2')).toEqual(['item 2']);
    expect(await where(name, 'isNot', 'item 2')).toHaveLength(5);
    expect(await where(name, 'isEmpty')).toEqual([null]);
    expect(await where(name, 'isNotEmpty')).toHaveLength(5);

    expect(await where(price, 'is', 20)).toEqual(['Item 10', 'apple_pie']);
    expect(await where(price, 'isNot', 20)).toEqual(['item 2', 'Zebra 100%', null, 'Übung']);
    expect(await where(price, 'gt', 20)).toEqual(['Übung']);
    expect(await where(price, 'gte', 20)).toEqual(['Item 10', 'apple_pie', 'Übung']);
    expect(await where(price, 'lt', 5.5)).toEqual([null]);
    expect(await where(price, 'lte', 5.5)).toEqual(['item 2', null]);

    expect(await where(due, 'is', '2026-05-01')).toEqual(['Item 10']);
    expect(await where(due, 'gt', '2026-05-01')).toEqual([null, 'apple_pie']);
    expect(await where(due, 'isEmpty')).toEqual(['Zebra 100%', 'Übung']);
    expect(await where(paid, 'is', true)).toEqual(['Item 10', 'apple_pie']);
    expect(await where(paid, 'is', false)).toHaveLength(4);
    expect(await where(status, 'is', status.choices[0]!.id)).toEqual(['item 2', null]);
    expect(await where(status, 'isNot', status.choices[0]!.id)).toHaveLength(4);
  });

  it('combines conditions with all or any, and with a search', async () => {
    const conditions = [
      { fieldId: price.id, operator: 'is', value: 20 },
      { fieldId: due.id, operator: 'isEmpty' },
    ];
    expect(await names({ filter: { match: 'all', conditions } })).toEqual([]);
    const any = { match: 'any', conditions };
    expect(await names({ filter: any })).toEqual(['Item 10', 'Zebra 100%', 'apple_pie', 'Übung']);
    expect(await names({ filter: any, search: 'item' })).toEqual(['Item 10']);
    expect(await names({ filter: { match: 'any', conditions: [] } })).toHaveLength(6);
  });

  it('sorts naturally, with empty cells last in both directions', async () => {
    const by = (field: Field, direction = 'asc') =>
      names({ sort: [{ fieldId: field.id, direction }] });
    const ascending = ['apple_pie', 'item 2', 'Item 10', 'Übung', 'Zebra 100%'];
    expect(await by(name)).toEqual([...ascending, null]);
    expect(await by(name, 'desc')).toEqual([...ascending.toReversed(), null]);
    expect(await by(price, 'desc')).toEqual([
      'Übung',
      'Item 10',
      'apple_pie',
      'item 2',
      null,
      'Zebra 100%',
    ]);
    // Select fields sort by the order of their choices.
    expect(await by(status)).toEqual([
      'item 2',
      null,
      'Zebra 100%',
      'Item 10',
      'Übung',
      'apple_pie',
    ]);
  });

  it('pages through any sort order without repeating or losing records', async () => {
    const fields = [name, price, due, paid, status];
    const orders = fields.flatMap((first, index) =>
      ['asc', 'desc'].map((direction) => [
        { fieldId: first.id, direction },
        { fieldId: fields[(index + 1) % fields.length]!.id, direction: 'desc' },
      ]),
    );
    for (const sort of orders) {
      const whole: RecordPage = (await query({ sort }).expect(200)).body;
      const seen: string[] = [];
      let cursor: string | undefined;
      do {
        const page: RecordPage = (await query({ sort, limit: 1, cursor }).expect(200)).body;
        expect(page.total).toBe(cursor ? null : 6);
        seen.push(...page.records.map(({ id }) => id));
        cursor = page.nextCursor ?? undefined;
      } while (cursor);
      expect(seen).toEqual(whole.records.map(({ id }) => id));
    }
  });

  it('rejects queries that do not fit the table', async () => {
    const filter = (condition: object) => ({ filter: { conditions: [condition] } });
    const rejected = [
      filter({ fieldId: 'fld_0000000000000000', operator: 'isEmpty' }),
      filter({ fieldId: `${name.id}" or 1=1`, operator: 'isEmpty' }),
      filter({ fieldId: price.id, operator: 'contains', value: '1' }),
      filter({ fieldId: price.id, operator: 'gt', value: '1' }),
      filter({ fieldId: price.id, operator: 'gt' }),
      filter({ fieldId: name.id, operator: 'contains', value: '' }),
      filter({ fieldId: name.id, operator: 'isEmpty', value: 'x' }),
      filter({ fieldId: due.id, operator: 'is', value: '2026-02-30' }),
      filter({ fieldId: status.id, operator: 'is', value: 'Open' }),
      { sort: [{ fieldId: 'fld_0000000000000000' }] },
      { sort: [{ fieldId: name.id }, { fieldId: name.id }] },
      { sort: [{ fieldId: name.id, direction: 'asc; drop table field' }] },
      { search: 'x'.repeat(201) },
      { search: 'a\0b' },
      { limit: 501 },
      { cursor: 'abc' },
    ];
    for (const body of rejected) await query(body).expect(400);

    // A cursor belongs to one sort order.
    const { nextCursor: cursor } = (await query({ limit: 1 }).expect(200)).body;
    await query({ limit: 1, cursor, sort: [{ fieldId: name.id }] }).expect(400);
  });

  it('finds the records of a range of dates, whatever the filter says', async () => {
    const within = { fieldId: due.id, from: '2026-01-31', to: '2026-05-01' };
    expect(await names({ within })).toEqual(['Item 10', 'item 2']);
    const either = (value: string) => ({ fieldId: name.id, operator: 'contains', value });
    const filter = { match: 'any', conditions: [either('zebra'), either('item 2')] };
    expect(await names({ within, filter })).toEqual(['item 2']);
    await query({ within: { ...within, fieldId: price.id } }).expect(400);
    await query({ within: { ...within, to: '2026-02-30' } }).expect(400);
  });

  it('hides records from other users', async () => {
    const stranger = await signedInClient(app);
    await stranger.post(`/api/tables/${tableId}/records/query`).send({}).expect(404);
  });

  it('answers quickly with 100,000 records', async () => {
    // Added directly, because the API takes 50 at a time.
    await app.get<Pool>(PG_POOL).query(`
      INSERT INTO data."${tableId}" (id, "${name.id}", "${price.id}")
      SELECT 'rec_' || substr(md5(i::text), 1, 16), 'Customer ' || i, i % 1000
      FROM generate_series(1, 100000) i`);
    const slow = {
      search: 'customer 9',
      filter: { conditions: [{ fieldId: price.id, operator: 'lt', value: 500 }] },
      sort: [{ fieldId: price.id, direction: 'desc' }, { fieldId: name.id }],
      limit: 500,
    };
    const start = performance.now();
    const page: RecordPage = (await query(slow).expect(200)).body;
    // Far more than it should need, to leave room for busy test machines.
    expect(performance.now() - start).toBeLessThan(3000);
    expect(page.records).toHaveLength(500);
    expect(page.records[0]!.values[name.id]).toBe('Customer 9499');
    expect(page.total).toBeGreaterThan(500);
  });
});
