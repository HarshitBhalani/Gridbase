import type { WorkspaceTeam } from '@gridbase/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Pool } from 'pg';
import { PG_POOL } from '../src/database/pg-pool.js';
import { newClient, signedInClient, startApp, type TestClient } from './support/app.js';

describe('the team of a workspace', () => {
  let app: NestExpressApplication;
  let owner: TestClient;
  let guest: TestClient;
  let workspace: string;

  beforeAll(async () => {
    app = await startApp();
    [owner, guest] = await Promise.all([signedInClient(app), signedInClient(app)]);
  });
  beforeEach(async () => {
    const { id } = (await owner.post('/api/workspaces').send({ name: 'Agency' }).expect(201)).body;
    workspace = `/api/workspaces/${id}`;
  });

  afterAll(async () => {
    await app.close();
  });

  const team = async (client = owner): Promise<WorkspaceTeam> =>
    (await client.get(`${workspace}/team`).expect(200)).body;
  const invite = async () => {
    const { invite: made }: WorkspaceTeam = (await owner.put(`${workspace}/invite`).expect(200))
      .body;
    return `/api/invites/${made!.token}`;
  };
  const roles = async () => (await team()).members.map(({ role }) => role);
  const idOf = async (index: number) => (await team()).members[index]!.id;

  it('grows with a link', async () => {
    await guest.get(workspace).expect(404);
    const link = await invite();
    expect((await guest.get(link).expect(200)).body).toEqual({
      workspace: 'Agency',
      joined: false,
    });
    await guest.post(`${link}/join`).expect(200);
    await guest.post(`${link}/join`).expect(200);
    await guest.get(workspace).expect(200);
    expect(await roles()).toEqual(['OWNER', 'MEMBER']);

    // Members see the team, but cannot change it or invite others.
    expect((await team(guest)).invite).toBeNull();
    await guest.put(`${workspace}/invite`).expect(403);
    await guest.delete(`${workspace}/invite`).expect(403);
    await guest.delete(`${workspace}/members/${await idOf(0)}`).expect(403);
    await guest
      .patch(`${workspace}/members/${await idOf(1)}`)
      .send({ role: 'OWNER' })
      .expect(403);
  });

  it('is closed to links that were replaced, ended or are too old', async () => {
    const first = await invite();
    const second = await invite();
    await guest.post(`${first}/join`).expect(404);
    await owner.delete(`${workspace}/invite`).expect(204);
    await guest.get(second).expect(404);
    await guest.post(`${second}/join`).expect(404);

    const third = await invite();
    await app.get<Pool>(PG_POOL).query(`UPDATE invite SET "expiresAt" = now() - interval '1 day'`);
    await guest.post(`${third}/join`).expect(404);
    expect((await team()).invite).toBeNull();
    await newClient(app).get(third).expect(401);
    await guest.get(workspace).expect(404);
  });

  it('can lose members, who then see nothing of it', async () => {
    const link = await invite();
    await guest.post(`${link}/join`).expect(200);
    const base = (await owner.post(`${workspace}/bases`).send({ name: 'CRM' }).expect(201)).body;
    await guest.get(`/api/bases/${base.id}`).expect(200);
    await owner.delete(`${workspace}/members/${await idOf(1)}`).expect(204);
    await guest.get(`/api/bases/${base.id}`).expect(404);

    await guest.post(`${link}/join`).expect(200);
    await guest.delete(`${workspace}/members/${await idOf(1)}`).expect(204);
    expect(await roles()).toEqual(['OWNER']);
  });

  it('always keeps an owner', async () => {
    const me = await idOf(0);
    await owner.delete(`${workspace}/members/${me}`).expect(400);
    await owner.patch(`${workspace}/members/${me}`).send({ role: 'MEMBER' }).expect(400);

    await guest.post(`${await invite()}/join`).expect(200);
    const other = await idOf(1);
    await owner.patch(`${workspace}/members/${other}`).send({ role: 'OWNER' }).expect(204);
    // Both leave at the same moment. Only one of them can.
    const left = await Promise.all([
      owner.delete(`${workspace}/members/${me}`),
      guest.delete(`${workspace}/members/${other}`),
    ]);
    expect(new Set(left.map(({ status }) => status))).toEqual(new Set([204, 400]));
  });

  it('is hidden from others', async () => {
    await guest.get(`${workspace}/team`).expect(404);
    await guest.put(`${workspace}/invite`).expect(404);
    await guest.delete(`${workspace}/members/${await idOf(0)}`).expect(404);
  });
});
