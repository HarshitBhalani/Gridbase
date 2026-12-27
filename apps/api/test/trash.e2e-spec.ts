import {
  TRASH_DAYS,
  type BaseTrash,
  type Field,
  type TableDetail,
  type TableRecord,
  type TrashItemInput,
  type WorkspaceRole,
} from '@gridbase/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Pool } from 'pg';
import { PG_POOL } from '../src/database/pg-pool.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { TrashCleaner } from '../src/trash/trash-cleaner.js';
import { newBase } from './support/api-key.js';
import { signedInClient, startApp, type TestClient } from './support/app.js';

const DAY = 24 * 60 * 60 * 1000;
const EMPTY: BaseTrash = { tables: [], fields: [], records: [] };

describe('trash', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let pool: Pool;
  let owner: TestClient;
  let stranger: TestClient;
  let base: Awaited<ReturnType<typeof newBase>>;
  let orders: string;

  beforeAll(async () => {
    app = await startApp();
    prisma = app.get(PrismaService);
    pool = app.get<Pool>(PG_POOL);
    owner = await signedInClient(app);
    stranger = await signedInClient(app);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    base = await newBase(owner);
    orders = base.tableId;
  });

  const addTable = async (name: string): Promise<string> =>
    (await base.send(`bases/${base.baseId}/tables`, { name })).id;
  const addField = (tableId: string, field: object): Promise<Field> =>
    base.send(`tables/${tableId}/fields`, field);
  const detail = async (id: string): Promise<TableDetail> =>
    (await owner.get(`/api/tables/${id}`).expect(200)).body;
  const namesOf = async (id: string) => (await detail(id)).fields.map(({ name }) => name);
  const addRecords = async (tableId: string, ...names: string[]): Promise<TableRecord[]> => {
    const [first] = (await detail(tableId)).fields;
    const records = names.map((name) => ({ values: { [first!.id]: name } }));
    return base.send(`tables/${tableId}/records`, { records }) as unknown as TableRecord[];
  };
  const recordsOf = async (tableId: string): Promise<TableRecord[]> =>
    (await owner.get(`/api/tables/${tableId}/records`).expect(200)).body.records;
  const drop = (kind: 'bases' | 'tables' | 'fields', id: string) =>
    owner.delete(`/api/${kind}/${id}`).expect(204);
  const dropRecords = (tableId: string, records: TableRecord[]) =>
    owner
      .post(`/api/tables/${tableId}/records/delete`)
      .send({ ids: records.map(({ id }) => id) })
      .expect(204);
  const trash = async (client = owner): Promise<BaseTrash> =>
    (await client.get(`/api/bases/${base.baseId}/trash`).expect(200)).body;
  const act = (action: 'restore' | 'delete', item: TrashItemInput, client = owner) =>
    client.post(`/api/trash/${action}`).send(item);
  const restore = (item: TrashItemInput) => act('restore', item).expect(204);
  const removeForGood = (item: TrashItemInput) => act('delete', item).expect(204);
  /** Names of the tables with records or links that exist in the database. */
  const stored = async (...names: string[]): Promise<string[]> => {
    const { rows } = await pool.query(
      `select table_name as name from information_schema.tables
        where table_schema = 'data' and table_name = any($1) order by 1`,
      [names],
    );
    return rows.map(({ name }) => name);
  };
  async function member(role: WorkspaceRole) {
    const client = await signedInClient(app);
    const { id: userId } = await prisma.user.findUniqueOrThrow({ where: { email: client.email } });
    await prisma.workspaceMember.create({ data: { workspaceId: base.workspaceId, userId, role } });
    return client;
  }

  it('shows deleted bases, and brings them back or removes them', async () => {
    const item = { kind: 'base', id: base.baseId } as const;
    await addRecords(orders, 'First');
    await act('restore', item).expect(404);
    await drop('bases', base.baseId);
    const bases = (await owner.get('/api/trash').expect(200)).body;
    expect(bases[0]).toEqual({
      id: base.baseId,
      name: 'CRM',
      workspace: 'Agency',
      deletedAt: expect.stringMatching(/Z$/),
      deletedBy: 'Test',
    });
    await owner.get(`/api/bases/${base.baseId}/trash`).expect(404);
    expect((await stranger.get('/api/trash').expect(200)).body).toEqual([]);

    await restore(item);
    expect(await recordsOf(orders)).toHaveLength(1);
    await drop('bases', base.baseId);
    await removeForGood(item);
    await act('restore', item).expect(404);
    await act('delete', item).expect(404);
    expect(await stored(orders)).toEqual([]);
    expect(await prisma.table.count({ where: { id: orders } })).toBe(0);
  });

  it('brings back a table with its records and the links that lead to it', async () => {
    const clients = await addTable('Clients');
    const link = await addField(orders, {
      name: 'Client',
      type: 'LINK',
      options: { tableId: clients },
    });
    const [order] = await addRecords(orders, 'First');
    const [client] = await addRecords(clients, 'Harbor');
    await owner
      .patch(`/api/tables/${orders}/records`)
      .send({ records: [{ id: order!.id, values: { [link.id]: [{ id: client!.id }] } }] })
      .expect(200);
    const links = [link.id, link.options.inverseId!].toSorted()[0]!;

    await drop('tables', clients);
    const { tables, ...rest } = await trash();
    expect(tables).toMatchObject([{ id: clients, name: 'Clients', deletedBy: 'Test' }]);
    expect(rest).toEqual({ fields: [], records: [] });
    expect(await namesOf(orders)).toEqual(['Name']);

    await restore({ kind: 'table', id: clients });
    expect(await trash()).toEqual(EMPTY);
    expect((await recordsOf(orders))[0]!.values[link.id]).toEqual([
      { id: client!.id, name: 'Harbor' },
    ]);
    expect(await stored(clients, links)).toHaveLength(2);

    await drop('tables', clients);
    await removeForGood({ kind: 'table', id: clients });
    expect(await stored(clients, links, orders)).toEqual([orders]);
    expect(await prisma.field.count({ where: { tableId: orders } })).toBe(1);
    expect(await recordsOf(orders)).toHaveLength(1);
  });

  it('brings back a field with its values, at the end and with a free name', async () => {
    const { id } = await addField(orders, { name: 'City', type: 'TEXT' });
    const [order] = await addRecords(orders, 'First');
    await owner
      .patch(`/api/tables/${orders}/records`)
      .send({ records: [{ id: order!.id, values: { [id]: 'Pune' } }] })
      .expect(200);
    await drop('fields', id);
    expect((await trash()).fields).toMatchObject([
      { id, name: 'City', tableId: orders, table: 'Orders', deletedBy: 'Test' },
    ]);
    await addField(orders, { name: 'city', type: 'TEXT' });
    await restore({ kind: 'field', id });
    const names = await namesOf(orders);
    expect(names.slice(0, 2)).toEqual(['Name', 'city']);
    expect(names[2]).toMatch(/^City.*2/);
    expect((await recordsOf(orders))[0]!.values[id]).toBe('Pune');

    await drop('fields', id);
    await removeForGood({ kind: 'field', id });
    expect(await trash()).toEqual(EMPTY);
    const { rows } = await pool.query(
      'select 1 from information_schema.columns where table_name = $1 and column_name = $2',
      [orders, id],
    );
    expect(rows).toEqual([]);
  });

  it('brings back both sides of a link together', async () => {
    const clients = await addTable('Clients');
    const { id, options } = await addField(orders, {
      name: 'Client',
      type: 'LINK',
      options: { tableId: clients },
      inverseName: 'Orders',
    });
    const inverseId = options.inverseId!;
    await drop('fields', id);
    const { fields } = await trash();
    expect(fields.map((field) => field.id).toSorted()).toEqual([id, inverseId].toSorted());

    // It cannot work without the other table.
    await drop('tables', clients);
    const refused = await act('restore', { kind: 'field', id }).expect(400);
    expect(refused.body.message).toContain('Restore the table "Clients" first');
    await restore({ kind: 'table', id: clients });

    await addField(clients, { name: 'Orders', type: 'TEXT' });
    await restore({ kind: 'field', id: inverseId });
    expect(await namesOf(orders)).toEqual(['Name', 'Client']);
    expect(await namesOf(clients)).toEqual(['Name', 'Orders', expect.stringMatching(/Orders.*2/)]);
    expect((await trash()).fields).toEqual([]);

    await drop('fields', inverseId);
    await removeForGood({ kind: 'field', id });
    expect((await trash()).fields).toEqual([]);
    expect(await stored(id, inverseId)).toEqual([]);
  });

  it('shows records by name, and brings them back or removes them', async () => {
    const [first, second, third] = await addRecords(orders, 'First', 'Second', '');
    await dropRecords(orders, [first!, second!, third!]);
    const { records } = await trash();
    expect(records.map(({ name }) => name).toSorted()).toEqual(['', 'First', 'Second']);
    expect(records[0]).toMatchObject({ tableId: orders, table: 'Orders', deletedBy: 'Test' });

    await restore({ kind: 'record', id: first!.id, tableId: orders });
    expect((await recordsOf(orders)).map(({ id }) => id)).toEqual([first!.id]);

    const item = { kind: 'record', id: second!.id, tableId: orders } as const;
    const where = { tableId: orders, recordId: second!.id };
    expect(await prisma.recordChange.count({ where })).toBe(1);
    await removeForGood(item);
    expect(await prisma.recordChange.count({ where })).toBe(0);
    await act('restore', item).expect(404);
    await act('delete', item).expect(404);
    // What is in use cannot be removed from here.
    await act('delete', { ...item, id: first!.id }).expect(404);
    expect((await trash()).records).toHaveLength(1);
  });

  it('follows the roles, and tells strangers nothing', async () => {
    const field = await addField(orders, { name: 'City', type: 'TEXT' });
    const old = await addTable('Old');
    const [record] = await addRecords(orders, 'First');
    await dropRecords(orders, [record!]);
    await drop('fields', field.id);
    await drop('tables', old);
    const items: TrashItemInput[] = [
      { kind: 'record', id: record!.id, tableId: orders },
      { kind: 'field', id: field.id },
      { kind: 'table', id: old },
    ];

    const creator = await member('CREATOR');
    const editor = await member('EDITOR');
    const viewer = await member('VIEWER');
    expect(await trash(creator)).toEqual(await trash());
    const seen = await trash(editor);
    expect(seen).toMatchObject({ tables: [], fields: [] });
    expect(seen.records).toHaveLength(1);
    await viewer.get(`/api/bases/${base.baseId}/trash`).expect(403);
    await stranger.get(`/api/bases/${base.baseId}/trash`).expect(404);
    for (const item of items) {
      for (const action of ['restore', 'delete'] as const) {
        await act(action, item, stranger).expect(404);
        await act(action, item, viewer).expect(403);
        if (item.kind !== 'record') await act(action, item, editor).expect(403);
      }
    }
    await act('restore', items[0]!, editor).expect(204);

    const whole = { kind: 'base', id: base.baseId } as const;
    await drop('bases', base.baseId);
    const inTrash = async (client: TestClient) =>
      (await client.get('/api/trash').expect(200)).body.map(({ id }: { id: string }) => id);
    expect(await inTrash(creator)).toEqual([base.baseId]);
    expect(await inTrash(editor)).toEqual([]);
    for (const action of ['restore', 'delete'] as const) {
      await act(action, whole, editor).expect(403);
      await act(action, whole, stranger).expect(404);
      // Its parts cannot be reached without it.
      for (const item of items) await act(action, item).expect(404);
    }
    await act('restore', { kind: 'base', id: 'x' }).expect(400);
  });

  it('removes what is too old, and nothing else', async () => {
    const field = await addField(orders, { name: 'City', type: 'TEXT' });
    const kept = await addField(orders, { name: 'Street', type: 'TEXT' });
    const old = await addTable('Old');
    const recent = await addTable('Recent');
    const [first, second] = await addRecords(orders, 'First', 'Second', 'Third');
    await dropRecords(orders, [first!, second!]);
    for (const { id } of [field, kept]) await drop('fields', id);
    for (const id of [old, recent]) await drop('tables', id);
    const other = await newBase(owner);
    await drop('bases', other.baseId);

    const ago = (days: number) => new Date(Date.now() - days * DAY);
    const [before, after] = [ago(TRASH_DAYS + 1), ago(TRASH_DAYS - 1)];
    const age = (table: string, id: string, date: Date) =>
      pool.query(`update public."${table}" set "deletedAt" = $1 where id = $2`, [date, id]);
    await age('field', field.id, before);
    await age('field', kept.id, after);
    await age('table', old, before);
    await age('table', recent, after);
    await age('base', other.baseId, before);
    for (const [record, date] of [
      [first, before],
      [second, after],
    ] as const) {
      await pool.query(`update data."${orders}" set deleted_at = $1 where id = $2`, [
        date,
        record!.id,
      ]);
    }

    await app.get(TrashCleaner).run();
    const left = await trash();
    expect(left.tables.map(({ id }) => id)).toEqual([recent]);
    expect(left.fields.map(({ id }) => id)).toEqual([kept.id]);
    expect(left.records.map(({ id }) => id)).toEqual([second!.id]);
    expect(await recordsOf(orders)).toHaveLength(1);
    expect(await stored(old, other.tableId)).toEqual([]);
    expect(await prisma.base.count({ where: { id: other.baseId } })).toBe(0);
  });
});
