import { createHmac } from 'node:crypto';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { text } from 'node:stream/consumers';
import {
  AUTOMATION_RUNS_PER_DAY,
  type AutomationDetail,
  type AutomationRun,
  type AutomationSettings,
} from '@gridbase/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Dispatcher } from '../src/automations/dispatcher.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { apiClient, newBase } from './support/api-key.js';
import { signedInClient, startApp, type TestClient } from './support/app.js';

interface Received {
  headers: IncomingHttpHeaders;
  body: string;
  json: { type: string; test: boolean; data: { records: Record<string, any>[] } };
}

describe('Automations', () => {
  let app: NestExpressApplication;
  let owner: TestClient;
  let prisma: PrismaService;
  /** The program that gets the records. */
  let receiver: Server;
  let received: Received[] = [];
  let answer = 200;

  beforeAll(async () => {
    app = await startApp();
    prisma = app.get(PrismaService);
    owner = await signedInClient(app);
    receiver = createServer((request, response) => {
      void text(request).then((body) => {
        received.push({ headers: request.headers, body, json: JSON.parse(body) });
        response.writeHead(answer).end();
      });
    }).listen(0, '127.0.0.1');
    await new Promise((resolve) => receiver.once('listening', resolve));
  });
  beforeEach(() => {
    received = [];
    answer = 200;
  });
  afterAll(async () => {
    receiver.close();
    await app.close();
  });

  async function newAutomation(settings: Partial<AutomationSettings> = {}) {
    const base = await newBase(owner);
    const { send, tableId } = base;
    const status = await send(`tables/${tableId}/fields`, {
      name: 'Status',
      type: 'SELECT',
      choices: [{ name: 'Open' }, { name: 'Paid' }],
    });
    const { body: table } = await owner.get(`/api/tables/${tableId}`);
    const name = table.fields[0].id as string;
    const { id } = await send('automations', { name: 'Tell the shop', tableId });
    const path = `/api/automations/${id}`;
    const url = `http://127.0.0.1:${(receiver.address() as AddressInfo).port}/hook`;
    const change = (changes: object) => owner.patch(path).send(changes);
    const configure = (more: Partial<AutomationSettings>) =>
      change({ enabled: true, settings: { event: 'created', fieldIds: [], url, ...more } });
    await configure(settings).expect(200);

    const records = `/api/tables/${tableId}/records`;
    return {
      ...base,
      id: id as string,
      path,
      change,
      configure,
      name,
      statusId: status.id as string,
      open: status.choices[0].id as string,
      paid: status.choices[1].id as string,
      detail: async (): Promise<AutomationDetail> =>
        (await owner.get(`/api/bases/${base.baseId}/automations`)).body[0],
      runs: async (): Promise<AutomationRun[]> => (await owner.get(`${path}/runs`)).body,
      add: async (...values: object[]): Promise<string[]> => {
        const body = { records: values.map((item) => ({ values: item })) };
        const { body: created } = await owner.post(records).send(body).expect(201);
        return created.map((record: { id: string }) => record.id);
      },
      edit: (recordId: string, values: object) =>
        owner
          .patch(records)
          .send({ records: [{ id: recordId, values }] })
          .expect(200),
      remove: (ids: string[]) => owner.post(`${records}/delete`).send({ ids }).expect(204),
      restore: (ids: string[]) => owner.post(`${records}/restore`).send({ ids }).expect(204),
    };
  }

  const receivedSoon = (count: number) =>
    vi.waitFor(() => expect(received).toHaveLength(count), { timeout: 5000, interval: 20 });
  /** Long enough for a request that should not come. */
  const settle = () => new Promise((resolve) => setTimeout(resolve, 200));

  it('sends new records, signed', async () => {
    const { add, name, statusId, open, detail, runs } = await newAutomation();
    const ids = await add({ [name]: 'Chair', [statusId]: open }, { [name]: 'Table' });
    await receivedSoon(1);

    const [{ headers, body, json }] = received as [Received];
    expect(json).toMatchObject({
      type: 'record.created',
      test: false,
      data: {
        table: { name: 'Orders' },
        records: [
          { id: ids[0], values: { Name: 'Chair', Status: 'Open' } },
          { id: ids[1], values: { Name: 'Table', Status: null } },
        ],
      },
    });
    const secret = (await detail()).secret!;
    const signed = `${headers['webhook-id'] as string}.${headers['webhook-timestamp'] as string}.${body}`;
    const key = Buffer.from(secret.replace('whsec_', ''), 'base64');
    const signature = createHmac('sha256', key).update(signed).digest('base64');
    expect(headers['webhook-signature']).toBe(`v1,${signature}`);

    await vi.waitFor(async () =>
      expect(await runs()).toEqual([
        expect.objectContaining({ status: 'DONE', answer: 200, attempts: 1, recordCount: 2 }),
      ]),
    );
  });

  it('only runs for real changes of the chosen fields, in records that match', async () => {
    const setup = await newAutomation();
    const { add, edit, configure, name, statusId, open, paid } = setup;
    await configure({
      event: 'changed',
      fieldIds: [statusId],
      filter: { match: 'all', conditions: [{ fieldId: statusId, operator: 'is', value: paid }] },
    }).expect(200);
    const [id] = (await add({ [name]: 'Chair', [statusId]: open })) as [string];
    await edit(id, { [name]: 'Armchair' });
    await edit(id, { [statusId]: open });
    await edit(id, { [statusId]: null });
    await settle();
    expect(received).toHaveLength(0);

    await edit(id, { [statusId]: paid });
    await receivedSoon(1);
    expect(received[0]!.json.type).toBe('record.changed');
    expect(received[0]!.json.data.records).toMatchObject([
      { id, values: { Name: 'Armchair', Status: 'Paid' } },
    ]);
    await edit(id, { [statusId]: paid, [name]: 'Sofa' });
    await settle();
    expect(received).toHaveLength(1);
  });

  it('tells about deleted records, also through the public API', async () => {
    const { add, remove, restore, configure, baseId, tableId, newKey } = await newAutomation({
      event: 'deleted',
    });
    const ids = await add({}, {});
    await remove(ids);
    await remove(ids);
    await receivedSoon(1);
    expect(received[0]!.json).toMatchObject({
      type: 'record.deleted',
      data: { records: ids.map((id) => ({ id })) },
    });

    await configure({ event: 'created' }).expect(200);
    await restore(ids);
    await receivedSoon(2);
    expect(received[1]!.json.data.records).toHaveLength(2);
    await apiClient(app, (await newKey()).key)
      .post(`/api/v1/bases/${baseId}/tables/${tableId}/records`)
      .send({ records: [{ values: { Name: 'From a program' } }] })
      .expect(201);
    await receivedSoon(3);
  });

  it('sends every type of cell as the public API does', async () => {
    const { add, configure, name, send, tableId } = await newAutomation();
    const field = (body: object) => send(`tables/${tableId}/fields`, body);
    const choices = [{ name: 'Web' }, { name: 'Print' }];
    const tags = await field({ name: 'Tags', type: 'MULTISELECT', choices });
    const part = await field({ name: 'Part of', type: 'LINK', options: { tableId } });
    await field({ name: 'No.', type: 'AUTONUMBER' });
    const count = await field({
      name: 'Parts',
      type: 'ROLLUP',
      options: { linkId: part.id, calculation: 'count' },
    });
    const [first] = await add({ [name]: 'Set' });
    await receivedSoon(1);
    await add({ [name]: 'Chair', [tags.id]: [tags.choices[1].id], [part.id]: [{ id: first }] });
    await receivedSoon(2);
    expect(received[1]!.json.data.records[0]!.values).toMatchObject({
      Tags: ['Print'],
      'Part of': [{ id: first, name: 'Set' }],
      'No.': 2,
      Parts: 1,
    });

    // A number that Gridbase works out never changes by itself.
    const refused = await configure({ event: 'changed', fieldIds: [count.id] }).expect(400);
    expect(refused.body.message).toContain('is calculated');
  });

  it('rests while its table or base is in the trash', async () => {
    for (const kind of ['tables', 'bases'] as const) {
      received = [];
      const { add, id, baseId, tableId } = await newAutomation();
      answer = 500;
      await add({});
      await receivedSoon(1);
      await owner.delete(`/api/${kind}/${kind === 'bases' ? baseId : tableId}`).expect(204);
      const where = { automationId: id };
      await vi.waitFor(async () => {
        const waiting = { ...where, status: 'WAITING', answer: 500 } as const;
        expect(await prisma.automationRun.count({ where: waiting })).toBe(1);
      });
      await prisma.automationRun.updateMany({ where, data: { nextAttemptAt: new Date() } });
      app.get(Dispatcher).wake();
      await vi.waitFor(async () =>
        expect(await prisma.automationRun.findFirst({ where })).toMatchObject({
          status: 'DONE',
          problem: 'Nothing was sent, because the table is in the trash',
        }),
      );
      expect(received).toHaveLength(1);
    }
  });

  it('tries again later, and stops after too many failures', async () => {
    const { add, id, runs, detail } = await newAutomation();
    const dispatcher = app.get(Dispatcher);
    const dueNow = async () => {
      const where = { automationId: id, status: 'WAITING' } as const;
      await prisma.automationRun.updateMany({ where, data: { nextAttemptAt: new Date() } });
      dispatcher.wake();
    };
    const runIs = (expected: Partial<AutomationRun>) =>
      vi.waitFor(async () => expect((await runs())[0]).toMatchObject(expected), { timeout: 5000 });

    answer = 500;
    await add({});
    await runIs({ status: 'WAITING', attempts: 1, problem: 'The server answered with 500' });
    const [run] = (await runs()) as [AutomationRun];
    const pause = new Date(run.nextAttemptAt!).getTime() - Date.now();
    expect(pause).toBeGreaterThan(50_000);
    expect(pause).toBeLessThan(61_000);

    answer = 204;
    await dueNow();
    await runIs({ status: 'DONE', attempts: 2, answer: 204, problem: null });
    // So the receiver can recognise a repeated request.
    expect(received[0]!.headers['webhook-id']).toBe(received[1]!.headers['webhook-id']);

    // A redirect could lead anywhere.
    answer = 302;
    await prisma.automation.update({ where: { id }, data: { failedInRow: 9 } });
    await add({});
    await runIs({ status: 'WAITING', problem: 'The server answered with 302' });
    await prisma.automationRun.updateMany({
      where: { automationId: id, status: 'WAITING' },
      data: { attempts: 4 },
    });
    await dueNow();
    await runIs({ status: 'FAILED', attempts: 5 });
    await vi.waitFor(async () =>
      expect(await detail()).toMatchObject({ enabled: false, stopped: true }),
    );
  });

  it('never keeps anyone from saving records', async () => {
    const { add, configure, send, tableId, runs, id } = await newAutomation();
    const field = await send(`tables/${tableId}/fields`, { name: 'Price', type: 'NUMBER' });
    await configure({
      filter: { match: 'all', conditions: [{ fieldId: field.id, operator: 'gt', value: 5 }] },
    }).expect(200);
    await owner.delete(`/api/fields/${field.id}`).expect(204);
    await add({});
    expect(await runs()).toMatchObject([
      { status: 'FAILED', problem: expect.stringContaining('The conditions do not work') },
    ]);

    // Nor does an automation that has run too often.
    await configure({}).expect(200);
    const row = {
      automationId: id,
      event: 'created',
      status: 'DONE',
      nextAttemptAt: null,
    } as const;
    await prisma.automationRun.createMany({
      data: Array.from({ length: AUTOMATION_RUNS_PER_DAY }, (_, index) => ({
        ...row,
        id: `run_${String(index).padStart(16, '0')}`,
      })),
    });
    await add({});
    await settle();
    expect(received).toHaveLength(0);
  });

  it('can be tested, repeated and turned off', async () => {
    const { add, path, change, configure, runs, detail } = await newAutomation();
    await owner.post(`${path}/test`).expect(400);
    const [first] = await add({});
    await receivedSoon(1);

    await change({ enabled: false }).expect(200);
    await add({});
    await settle();
    expect(received).toHaveLength(1);
    await owner.post(`${path}/test`).expect(201);
    await receivedSoon(2);
    expect(received[1]!.json).toMatchObject({ test: true, data: { records: [{ id: first }] } });

    const { id: runId } = (await runs()).at(-1)!;
    await owner.post(`${path}/runs/${runId}/repeat`).expect(201);
    await receivedSoon(3);
    expect(received[2]!.json).toEqual({ ...received[0]!.json, timestamp: expect.any(String) });

    await configure({ url: 'ftp://example.com' }).expect(400);
    const { body } = await configure({ url: '' }).expect(400);
    expect(body.message).toBe('Enter the address to send records to');
    expect(await detail()).toMatchObject({ enabled: false, stopped: false });
  });

  it('belongs to the members of the workspace', async () => {
    const { path, baseId, tableId, runs } = await newAutomation();
    const stranger = await signedInClient(app);
    await stranger.get(`/api/bases/${baseId}/automations`).expect(404);
    await stranger.post('/api/automations').send({ name: 'Spy', tableId }).expect(404);
    await stranger.patch(path).send({ name: 'Mine' }).expect(404);
    await stranger.get(`${path}/runs`).expect(404);
    await stranger.post(`${path}/test`).expect(404);
    await stranger.delete(path).expect(404);
    await owner.delete(path).expect(204);
    expect(await runs()).toMatchObject({ statusCode: 404 });
  });
});
