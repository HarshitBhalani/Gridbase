import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Pool } from 'pg';
import { PG_POOL } from '../src/database/pg-pool.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { signedInClient, startApp, type TestClient } from './support/app.js';

async function createAll(client: TestClient) {
  const workspace = await client.post('/api/workspaces').send({ name: 'Agency' }).expect(201);
  const base = await client
    .post(`/api/workspaces/${workspace.body.id}/bases`)
    .send({ name: 'CRM' })
    .expect(201);
  const table = await client
    .post(`/api/bases/${base.body.id}/tables`)
    .send({ name: 'Clients' })
    .expect(201);
  return {
    workspaceId: workspace.body.id as string,
    baseId: base.body.id as string,
    tableId: table.body.id as string,
  };
}

describe('workspaces, bases and tables', () => {
  let app: NestExpressApplication;
  let owner: TestClient;
  let stranger: TestClient;

  beforeAll(async () => {
    app = await startApp();
    [owner, stranger] = await Promise.all([signedInClient(app), signedInClient(app)]);
  });

  afterAll(async () => {
    await app.close();
  });

  it('creates and lists a workspace, base and table', async () => {
    const { workspaceId, baseId, tableId } = await createAll(owner);

    const list = await owner.get('/api/workspaces').expect(200);
    expect(list.body).toContainEqual({ id: workspaceId, name: 'Agency', role: 'OWNER' });
    await owner.get(`/api/workspaces/${workspaceId}`).expect(200, {
      id: workspaceId,
      name: 'Agency',
      bases: [{ id: baseId, name: 'CRM' }],
      role: 'OWNER',
    });
    const base = await owner.get(`/api/bases/${baseId}`).expect(200);
    expect(base.body).toEqual({
      id: baseId,
      name: 'CRM',
      workspaceId,
      tables: [{ id: tableId, name: 'Clients' }],
      role: 'OWNER',
    });
  });

  it('lists the bases of a person, with stars and the last opened first', async () => {
    const [person, other] = await Promise.all([signedInClient(app), signedInClient(app)]);
    const first = await createAll(person);
    const second = await createAll(person);
    const home = async () => (await person.get('/api/bases').expect(200)).body;
    const base = ({ baseId, workspaceId, tableId }: typeof first) => ({
      id: baseId,
      name: 'CRM',
      workspaceId,
      tables: [{ id: tableId, name: 'Clients' }],
      role: 'OWNER',
      openedAt: null,
      starred: false,
    });
    expect(await home()).toEqual([base(first), base(second)]);

    const use = `/api/bases/${second.baseId}/use`;
    await person.put(use).send({ opened: true }).expect(204);
    await person.put(use).send({ starred: true }).expect(204);
    expect(await home()).toEqual([
      { ...base(second), openedAt: expect.any(String), starred: true },
      base(first),
    ]);
    await person.put(use).send({}).expect(400);
    await other.put(use).send({ starred: true }).expect(404);
    expect((await other.get('/api/bases').expect(200)).body).toEqual([]);

    // It is in the trash then.
    await person.delete(`/api/bases/${second.baseId}`).expect(204);
    expect(await home()).toEqual([base(first)]);
    await person.put(use).send({ starred: false }).expect(404);
  });

  it('renames and deletes', async () => {
    const { workspaceId, baseId, tableId } = await createAll(owner);
    for (const path of [`workspaces/${workspaceId}`, `bases/${baseId}`, `tables/${tableId}`]) {
      const renamed = await owner.patch(`/api/${path}`).send({ name: '  New name ' }).expect(200);
      expect(renamed.body.name).toBe('New name');
    }
    await owner.delete(`/api/tables/${tableId}`).expect(204);
    const base = await owner.get(`/api/bases/${baseId}`).expect(200);
    expect(base.body.tables).toEqual([]);
    await owner.delete(`/api/bases/${baseId}`).expect(204);
    await owner.get(`/api/bases/${baseId}`).expect(404);
    await owner.delete(`/api/bases/${baseId}`).expect(404);
    expect((await owner.get(`/api/workspaces/${workspaceId}`).expect(200)).body.bases).toEqual([]);

    // A workspace is gone for good, together with what is in its trash.
    await owner.delete(`/api/workspaces/${workspaceId}`).expect(204);
    await owner.get(`/api/workspaces/${workspaceId}`).expect(404);
    const { rows } = await app
      .get<Pool>(PG_POOL)
      .query(`SELECT FROM pg_tables WHERE schemaname = 'data' AND tablename = $1`, [tableId]);
    expect(rows).toEqual([]);
  });

  it('hides everything from other users', async () => {
    const { workspaceId, baseId, tableId } = await createAll(owner);
    const name = { name: 'Hacked' };

    expect((await stranger.get('/api/workspaces').expect(200)).body).toEqual([]);
    await stranger.get(`/api/workspaces/${workspaceId}`).expect(404);
    await stranger.patch(`/api/workspaces/${workspaceId}`).send(name).expect(404);
    await stranger.delete(`/api/workspaces/${workspaceId}`).expect(404);
    await stranger.post(`/api/workspaces/${workspaceId}/bases`).send(name).expect(404);
    await stranger.get(`/api/bases/${baseId}`).expect(404);
    await stranger.patch(`/api/bases/${baseId}`).send(name).expect(404);
    await stranger.delete(`/api/bases/${baseId}`).expect(404);
    await stranger.post(`/api/bases/${baseId}/tables`).send(name).expect(404);
    await stranger.patch(`/api/tables/${tableId}`).send(name).expect(404);
    await stranger.delete(`/api/tables/${tableId}`).expect(404);

    const base = await owner.get(`/api/bases/${baseId}`).expect(200);
    expect(base.body).toMatchObject({ name: 'CRM', tables: [{ id: tableId, name: 'Clients' }] });
  });

  it('lets creators work in a workspace but not rename or delete it', async () => {
    const { workspaceId } = await createAll(owner);
    const member = await signedInClient(app);
    const prisma = app.get(PrismaService);
    const user = await prisma.user.findUniqueOrThrow({ where: { email: member.email } });
    await prisma.workspaceMember.create({
      data: { workspaceId, userId: user.id, role: 'CREATOR' },
    });

    await member.get(`/api/workspaces/${workspaceId}`).expect(200);
    await member.post(`/api/workspaces/${workspaceId}/bases`).send({ name: 'Mine' }).expect(201);
    await member.patch(`/api/workspaces/${workspaceId}`).send({ name: 'Mine' }).expect(403);
    await member.delete(`/api/workspaces/${workspaceId}`).expect(403);
  });

  it.each([
    ['empty', { name: '   ' }],
    ['too long', { name: 'x'.repeat(101) }],
    ['missing', {}],
    ['wrong type', { name: 5 }],
    ['unknown fields', { name: 'ok', id: 'wsp_mine' }],
  ])('rejects an invalid name: %s', async (_, body) => {
    await owner.post('/api/workspaces').send(body).expect(400);
  });

  it('rejects bodies over 1 MB', async () => {
    await owner
      .post('/api/workspaces')
      .send({ name: 'x'.repeat(1_100_000) })
      .expect(413);
  });
});
