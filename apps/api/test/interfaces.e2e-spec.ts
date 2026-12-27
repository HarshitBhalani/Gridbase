import type {
  Field,
  InterfaceSummary,
  PageDetail,
  PageElement,
  TableDetail,
} from '@gridbase/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { newId } from '../src/common/id.js';
import { newBase } from './support/api-key.js';
import { newClient, signedInClient, startApp, type TestClient } from './support/app.js';

let app: NestExpressApplication;
let owner: TestClient;
let base: Awaited<ReturnType<typeof newBase>>;
let ids: Record<'name' | 'price' | 'status' | 'due' | 'paid' | 'secret', string>;
let choices: Record<string, string>;

beforeAll(async () => {
  app = await startApp();
  owner = await signedInClient(app);
  base = await newBase(owner);
  const field = async (body: object): Promise<string> =>
    (await base.send(`tables/${base.tableId}/fields`, body)).id;
  const price = await field({ name: 'Price', type: 'NUMBER' });
  const status = await field({
    name: 'Status',
    type: 'SELECT',
    choices: [{ name: 'Open' }, { name: 'Done' }],
  });
  const due = await field({ name: 'Due', type: 'DATE' });
  const paid = await field({ name: 'Paid', type: 'CHECKBOX' });
  const secret = await field({ name: 'Secret', type: 'TEXT' });
  const table: TableDetail = (await owner.get(`/api/tables/${base.tableId}`)).body;
  ids = { name: table.fields[0]!.id, price, status, due, paid, secret };
  choices = Object.fromEntries(
    table.fields.find(({ id }) => id === status)!.choices.map(({ id, name }) => [name, id]),
  );
  const rows: [string, number | null, string | null, string | null][] = [
    ['Lamp', 10, 'Done', '2026-11-05'],
    ['Chair', 30, 'Open', '2027-01-20'],
    ['Table', 50, 'Open', '2027-01-02'],
    ['Sofa', null, null, null],
  ];
  await base.send(`tables/${base.tableId}/records`, {
    records: rows.map(([name, cost, state, date]) => ({
      values: {
        [ids.name]: name,
        [price]: cost,
        [status]: state && choices[state],
        [due]: date,
        [secret]: 'do not show',
      },
    })),
  });
});
afterAll(() => app.close());

const common = () => ({ id: newId('pag'), title: '', width: 12 as const, tableId: base.tableId });
const number = (more: object = {}): PageElement => ({
  type: 'number',
  calculation: 'count',
  ...common(),
  ...more,
});
const chart = (more: object = {}): PageElement => ({
  type: 'chart',
  calculation: 'count',
  height: 'medium',
  shape: 'bar',
  interval: 'month',
  groupBy: ids.status,
  ...common(),
  ...more,
});
const grid = (more: object = {}): PageElement => ({
  type: 'grid',
  height: 'medium',
  fields: [ids.name, ids.price],
  editable: false,
  ...common(),
  ...more,
});
const openOnly = () => ({
  match: 'all',
  conditions: [{ fieldId: ids.status, operator: 'is', value: choices.Open }],
});

const newInterface = async (): Promise<InterfaceSummary> =>
  base.send(`bases/${base.baseId}/interfaces`, { name: 'Shop' });
const publish = async (pageId: string, elements: PageElement[]): Promise<PageDetail> => {
  await owner.patch(`/api/pages/${pageId}`).send({ draft: { elements } }).expect(200);
  return (await owner.put(`/api/pages/${pageId}/published`).expect(200)).body;
};

describe('Element data', () => {
  const read = async (element: PageElement, cursor?: string) =>
    (
      await owner
        .post(`/api/bases/${base.baseId}/element-data`)
        .send({ element, cursor })
        .expect(200)
    ).body;

  it('calculates numbers', async () => {
    const value = (more?: object) => read(number(more)).then((data) => data.value);
    expect(await value()).toBe(4);
    expect(await value({ filter: openOnly() })).toBe(2);
    const price = { fieldId: ids.price };
    expect(await value({ calculation: 'sum', ...price })).toBe(90);
    expect(await value({ calculation: 'average', ...price })).toBe(30);
    expect(await value({ calculation: 'min', ...price })).toBe(10);
    expect(await value({ calculation: 'max', ...price })).toBe(50);
    const none = {
      match: 'all',
      conditions: [{ fieldId: ids.name, operator: 'is', value: 'Nothing' }],
    };
    expect(await value({ calculation: 'sum', filter: none, ...price })).toBe(0);
    expect(await value({ calculation: 'max', filter: none, ...price })).toBeNull();
  });

  it('groups records for charts', async () => {
    const groups = (more?: object) => read(chart(more)).then((data) => data.groups);
    expect(await groups()).toEqual([
      { label: 'Open', value: 2 },
      { label: 'Done', value: 1 },
      { label: null, value: 1 },
    ]);
    const sum = { calculation: 'sum', fieldId: ids.price };
    expect(await groups({ groupBy: ids.name, ...sum })).toEqual([
      { label: 'Table', value: 50 },
      { label: 'Chair', value: 30 },
      { label: 'Lamp', value: 10 },
      { label: 'Sofa', value: 0 },
    ]);
    // Records without a date are left out, and quiet months are there.
    expect(await groups({ groupBy: ids.due })).toEqual([
      { label: 'Nov 2026', value: 1 },
      { label: 'Dec 2026', value: 0 },
      { label: 'Jan 2027', value: 2 },
    ]);
    expect(await groups({ groupBy: ids.due, interval: 'year' })).toEqual([
      { label: '2026', value: 1 },
      { label: '2027', value: 2 },
    ]);
    expect(await groups({ groupBy: ids.paid })).toEqual([{ label: 'Not checked', value: 4 }]);
    expect(await groups({ groupBy: ids.price })).toEqual([
      { label: '10', value: 1 },
      { label: '30', value: 1 },
      { label: '50', value: 1 },
      { label: null, value: 1 },
    ]);
  });

  it('works with computed fields, times and links', async () => {
    const own = await newBase(owner);
    const { send, tableId } = own;
    const add = async (name: string, type: string, more: object = {}) =>
      send(`tables/${tableId}/fields`, { name, type, ...more });
    const money = { format: 'currency', currency: 'EUR' };
    const price = await add('Price', 'NUMBER', { options: money });
    const at = await add('At', 'DATETIME');
    const tags = await add('Tags', 'MULTISELECT', {
      choices: [{ name: 'Web' }, { name: 'Print' }],
    });
    const part = await add('Part of', 'LINK', { options: { tableId } });
    const total = await add('Total', 'ROLLUP', {
      options: { linkId: part.id, sourceId: price.id, calculation: 'sum' },
    });
    const person = await add('By', 'CREATED_BY');
    const name = (await owner.get(`/api/tables/${tableId}`)).body.fields[0].id as string;
    const save = async (values: object) =>
      (await send(`tables/${tableId}/records`, { records: [{ values }] }))[0].id as string;
    const set = await save({ [name]: 'Set', [price.id]: 20, [at.id]: '2026-11-30T23:30:00.000Z' });
    const both = tags.choices.map(({ id }: { id: string }) => id);
    for (const time of ['2026-12-01T00:30:00.000Z', '2026-12-31T09:00:00.000Z']) {
      await save({ [at.id]: time, [tags.id]: both, [part.id]: [{ id: set }] });
    }
    const data = async (element: PageElement) =>
      (
        await owner
          .post(`/api/bases/${own.baseId}/element-data`)
          .send({ element: { ...element, tableId } })
          .expect(200)
      ).body;

    const sum = { calculation: 'sum', fieldId: total.id };
    expect(await data(number(sum))).toEqual({ kind: 'number', value: 40, options: money });
    expect(await data(number())).toEqual({ kind: 'number', value: 3 });
    expect(await data(chart({ groupBy: at.id, ...sum }))).toMatchObject({
      options: money,
      groups: [
        { label: 'Nov 2026', value: 0 },
        { label: 'Dec 2026', value: 40 },
      ],
    });
    const labels = async (groupBy: string) =>
      (await data(chart({ groupBy }))).groups.map(({ label }: { label: string }) => label);
    expect(await labels(tags.id)).toEqual(['Web, Print', null]);
    expect(await labels(part.id)).toEqual(['Set', null]);

    // Visitors get names, but nothing about what is behind them.
    const { id, pages } = await send(`bases/${own.baseId}/interfaces`, { name: 'Shop' });
    const fields = [name, part.id, total.id, person.id];
    await publish(pages[0].id, [grid({ tableId, fields })]);
    const { body: shared } = await owner
      .put(`/api/interfaces/${id}/share`)
      .send({ shared: true })
      .expect(200);
    const { text, body } = await newClient(app).get(`/api/shared/${shared.shareToken}`).expect(200);
    const [{ data: shown }] = body.page.elements;
    expect(shown.fields.map((field: { options: object }) => field.options)).toEqual([
      {},
      {},
      {},
      {},
    ]);
    const userId = (await owner.get('/api/auth/get-session')).body.user.id as string;
    for (const hidden of [userId, price.id, 'inverseId', 'linkId', 'sourceId']) {
      expect(text).not.toContain(hidden);
    }
    expect(shown.page.records[1].values[part.id]).toMatchObject([{ name: 'Set' }]);

    await owner.delete(`/api/fields/${price.id}`).expect(204);
    expect(await data(number(sum))).toMatchObject({
      kind: 'broken',
      reason: expect.stringMatching(/^Total: /),
    });
  });

  it('lists only the chosen fields', async () => {
    const data = await read(
      grid({ filter: openOnly(), sort: [{ fieldId: ids.price, direction: 'desc' }] }),
    );
    expect(data.fields.map(({ name }: { name: string }) => name)).toEqual(['Name', 'Price']);
    expect(data.page.records.map(({ values }: { values: object }) => values)).toEqual([
      { [ids.name]: 'Table', [ids.price]: 50 },
      { [ids.name]: 'Chair', [ids.price]: 30 },
    ]);
    expect(data.page).toMatchObject({ total: 2, nextCursor: null });
  });

  it('shows nothing when a part of it was deleted', async () => {
    const gone = newId('fld');
    const filter = { match: 'all', conditions: [{ fieldId: gone, operator: 'isEmpty' }] };
    for (const element of [
      number({ filter }),
      grid({ filter }),
      grid({ tableId: newId('tbl') }),
      chart({ groupBy: gone }),
      number({ calculation: 'sum' }),
      number({ calculation: 'sum', fieldId: ids.name }),
    ]) {
      expect(await read(element)).toMatchObject({ kind: 'broken' });
    }
  });

  it('cannot reach tables of other bases', async () => {
    const other = await newBase(await signedInClient(app));
    expect(await read(number({ tableId: other.tableId }))).toMatchObject({ kind: 'broken' });
    await owner
      .post(`/api/bases/${other.baseId}/element-data`)
      .send({ element: number({ tableId: other.tableId }) })
      .expect(404);
  });
});

describe('Interfaces', () => {
  it('can be built, published, changed and deleted', async () => {
    const { id, pages, shareToken } = await newInterface();
    expect(shareToken).toBeNull();
    expect(pages).toMatchObject([{ name: 'Page 1' }]);
    const first = pages[0]!.id;
    const view = () => owner.get(`/api/interfaces/${id}/view`).expect(200);
    expect((await view()).body).toMatchObject({ name: 'Shop', pages: [], page: null });

    const element = number({ title: 'Products' });
    expect(await publish(first, [element])).toMatchObject({ changed: false });
    const { body } = await owner
      .patch(`/api/pages/${first}`)
      .send({ draft: { elements: [] } })
      .expect(200);
    expect(body).toMatchObject({ changed: true, draft: { elements: [] } });
    // Others still see what was published.
    expect((await view()).body.page).toMatchObject({
      id: first,
      elements: [{ title: 'Products', data: { kind: 'number', value: 4 } }],
    });
    const discarded = await owner.delete(`/api/pages/${first}/draft`).expect(200);
    expect(discarded.body).toMatchObject({ changed: false, draft: { elements: [element] } });

    const second = await base.send(`interfaces/${id}/pages`, {
      name: 'Orders',
      content: { elements: [grid()] },
    });
    await owner
      .put(`/api/interfaces/${id}/page-order`)
      .send({ pageIds: [second.id, first] })
      .expect(204);
    await owner
      .put(`/api/interfaces/${id}/page-order`)
      .send({ pageIds: [first] })
      .expect(409);
    // A page that was never published is not shown, and cannot be reset.
    expect((await view()).body.pages).toEqual([{ id: first, name: 'Page 1' }]);
    await owner.delete(`/api/pages/${second.id}/draft`).expect(400);

    await owner.delete(`/api/pages/${first}/published`).expect(200);
    expect((await view()).body.page).toBeNull();
    await owner.delete(`/api/pages/${first}`).expect(204);
    const list = await owner.get(`/api/bases/${base.baseId}/interfaces`).expect(200);
    expect(list.body.find((item: InterfaceSummary) => item.id === id).pages).toEqual([
      { id: second.id, name: 'Orders' },
    ]);
    await owner.delete(`/api/interfaces/${id}`).expect(204);
    await owner.get(`/api/pages/${second.id}`).expect(404);
  });

  it('refuses content that does not make sense', async () => {
    const { pages } = await newInterface();
    const element = number();
    for (const elements of [
      [element, element],
      [{ ...element, width: 5 }],
      [{ ...element, type: 'video' }],
      [{ ...element, script: 'x' }],
      Array.from({ length: 41 }, () => number()),
    ]) {
      await owner.patch(`/api/pages/${pages[0]!.id}`).send({ draft: { elements } }).expect(400);
    }
  });

  it('are hidden from people outside the workspace', async () => {
    const { id, pages } = await newInterface();
    const page = pages[0]!.id;
    await publish(page, [number()]);
    const stranger = await signedInClient(app);
    for (const path of [
      `bases/${base.baseId}/interfaces`,
      `interfaces/${id}/view`,
      `pages/${page}`,
    ]) {
      await stranger.get(`/api/${path}`).expect(404);
    }
    await stranger.patch(`/api/pages/${page}`).send({ name: 'Mine' }).expect(404);
    await stranger.put(`/api/pages/${page}/published`).expect(404);
    await stranger.put(`/api/interfaces/${id}/share`).send({ shared: true }).expect(404);
    await stranger.delete(`/api/interfaces/${id}`).expect(404);
    await newClient(app).get(`/api/interfaces/${id}/view`).expect(401);
  });
});

describe('Links to an interface', () => {
  const shareLink = async (id: string): Promise<string> => {
    const { body } = await owner
      .put(`/api/interfaces/${id}/share`)
      .send({ shared: true })
      .expect(200);
    return `/api/shared/${body.shareToken}`;
  };

  it('show published pages to anyone, and nothing else', async () => {
    const { id, pages } = await newInterface();
    const page = pages[0]!.id;
    const element = grid({ title: 'Stock', filter: openOnly(), editable: true });
    await publish(page, [element, chart({ groupBy: newId('fld') })]);
    const link = await shareLink(id);
    const visitor = newClient(app);
    const response = await visitor.get(link).expect(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body.page.elements).toMatchObject([
      { title: 'Stock', editIn: null, data: { page: { total: 2 } } },
      { data: { kind: 'broken', reason: 'This part of the page is not set up' } },
    ]);
    // Neither the filter nor what is in hidden fields, and no way to find the table.
    for (const hidden of ['do not show', ids.secret, 'conditions', base.tableId, base.baseId]) {
      expect(response.text).not.toContain(hidden);
    }
    const member = await owner.get(`/api/interfaces/${id}/view`).expect(200);
    expect(member.body.page.elements[0].editIn).toBe(base.tableId);

    // The draft and unpublished pages stay private.
    const draft = await base.send(`interfaces/${id}/pages`, { name: 'Plans' });
    await owner.patch(`/api/pages/${page}`).send({ draft: { elements: [] } });
    const again = await visitor.get(link).expect(200);
    expect(again.body.pages).toEqual([{ id: page, name: 'Page 1' }]);
    expect(again.body.page.elements).toHaveLength(2);
    await visitor.get(`${link}?page=${draft.id}`).expect(404);

    // The old link stays dead, also after sharing again.
    await owner.put(`/api/interfaces/${id}/share`).send({ shared: false }).expect(200);
    await visitor.get(link).expect(404);
    expect(await shareLink(id)).not.toBe(link);
    await visitor.get(link).expect(404);
    await visitor.get('/api/shared/guess').expect(400);
  });

  it('load long lists in parts', async () => {
    const own = await newBase(owner);
    const { fields }: TableDetail = (await owner.get(`/api/tables/${own.tableId}`)).body;
    await own.send(`tables/${own.tableId}/records`, {
      records: Array.from({ length: 60 }, (_, index) => ({
        values: { [fields[0]!.id]: `Row ${index}` },
      })),
    });
    const { id, pages } = await own.send(`bases/${own.baseId}/interfaces`, { name: 'Long' });
    const element = grid({ tableId: own.tableId, fields: [fields[0]!.id] });
    await publish(pages[0].id, [element]);
    const link = await shareLink(id);
    const visitor = newClient(app);
    const { nextCursor, records } = (await visitor.get(link).expect(200)).body.page.elements[0].data
      .page;
    expect(records).toHaveLength(50);
    const more = `${link}/${pages[0].id}/${element.id}`;
    const rest = await visitor.get(more).query({ cursor: nextCursor }).expect(200);
    expect(rest.body.page).toMatchObject({ nextCursor: null });
    expect(rest.body.page.records).toHaveLength(10);
    await visitor.get(more).expect(400);
    await visitor
      .get(`${link}/${pages[0].id}/${newId('pag')}`)
      .query({ cursor: nextCursor })
      .expect(404);
  });

  it('do not tell visitors what records are sorted by', async () => {
    const own = await newBase(owner);
    const [name] = (await owner.get(`/api/tables/${own.tableId}`)).body.fields as Field[];
    const salary = await own.send(`tables/${own.tableId}/fields`, {
      name: 'Salary',
      type: 'NUMBER',
    });
    await own.send(`tables/${own.tableId}/records`, {
      records: Array.from({ length: 51 }, (_, index) => ({
        values: { [name!.id]: 'Someone', [salary.id]: 70_000 + index },
      })),
    });
    const { id, pages } = await own.send(`bases/${own.baseId}/interfaces`, { name: 'People' });
    const element = {
      ...grid({ tableId: own.tableId, fields: [name!.id] }),
      sort: [{ fieldId: salary.id, direction: 'asc' as const }],
    };
    const others = { ...element, id: newId('pag') };
    await publish(pages[0].id, [element, others]);
    const link = await shareLink(id);
    const visitor = newClient(app);
    const read = async (client: TestClient, path: string): Promise<string> =>
      (await client.get(path).expect(200)).body.page.elements[0].data.page.nextCursor;
    const mine = await read(owner, `/api/interfaces/${id}/view`);
    expect(Buffer.from(mine, 'base64url').toString()).toContain('70049');

    const cursor = await read(visitor, link);
    expect(Buffer.from(cursor, 'base64url').toString('latin1')).not.toContain('700');
    const more = async (elementId: string, given: string) =>
      (
        await visitor
          .get(`${link}/${pages[0].id}/${elementId}`)
          .query({ cursor: given })
          .expect(200)
      ).body;
    expect((await more(element.id, cursor)).page.records).toHaveLength(1);
    // Neither one of a member, nor one of another list.
    expect(await more(element.id, mine)).toMatchObject({ kind: 'broken' });
    expect(await more(others.id, cursor)).toMatchObject({ kind: 'broken' });
  });

  it('are limited for each visitor', async () => {
    const { id } = await newInterface();
    const link = await shareLink(id);
    const visitor = newClient(app);
    for (let count = 0; count < 60; count++) await visitor.get(link).expect(200);
    const { headers } = await visitor.get(link).expect(429);
    expect(Number(headers['retry-after'])).toBeGreaterThan(0);
    await newClient(app).get(link).expect(200);
  });
});
