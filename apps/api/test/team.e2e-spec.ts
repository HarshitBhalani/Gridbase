import type { InviteInput, WorkspaceTeam } from '@gridbase/shared';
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
  const invite = async (role: InviteInput['role'] = 'EDITOR') => {
    const { body } = await owner.put(`${workspace}/invite`).send({ role }).expect(200);
    const { invite: made }: WorkspaceTeam = body;
    expect(made!.role).toBe(role);
    return `/api/invites/${made!.token}`;
  };
  const roles = async () => (await team()).members.map(({ role }) => role);
  const idOf = async (index: number) => (await team()).members[index]!.id;

  it('grows with a link', async () => {
    await guest.get(workspace).expect(404);
    const link = await invite();
    expect((await guest.get(link).expect(200)).body).toEqual({
      workspace: 'Agency',
      role: 'EDITOR',
      joined: false,
    });
    await guest.post(`${link}/join`).expect(200);
    await guest.post(`${link}/join`).expect(200);
    await guest.get(workspace).expect(200);
    expect(await roles()).toEqual(['OWNER', 'EDITOR']);

    // Others see the team, but cannot change it or invite anyone.
    expect((await team(guest)).invite).toBeNull();
    await guest.put(`${workspace}/invite`).send({ role: 'VIEWER' }).expect(403);
    await guest.delete(`${workspace}/invite`).expect(403);
    await guest.delete(`${workspace}/members/${await idOf(0)}`).expect(403);
    await guest
      .patch(`${workspace}/members/${await idOf(1)}`)
      .send({ role: 'OWNER' })
      .expect(403);
  });

  it('gives the role of the link, but not to those who are in it already', async () => {
    await guest.post(`${await invite('VIEWER')}/join`).expect(200);
    expect(await roles()).toEqual(['OWNER', 'VIEWER']);
    const link = await invite('CREATOR');
    for (const [client, role] of [
      [guest, 'VIEWER'],
      [owner, 'OWNER'],
    ] as const) {
      expect((await client.get(link).expect(200)).body).toMatchObject({ role, joined: true });
      await client.post(`${link}/join`).expect(200);
    }
    expect(await roles()).toEqual(['OWNER', 'VIEWER']);
    const other = await signedInClient(app);
    await other.post(`${link}/join`).expect(200);
    expect(await roles()).toEqual(['OWNER', 'VIEWER', 'CREATOR']);

    // Nobody becomes an owner with a link.
    await owner.put(`${workspace}/invite`).send({ role: 'OWNER' }).expect(400);
    await owner.put(`${workspace}/invite`).expect(400);
    expect((await team()).invite!.role).toBe('CREATOR');
  });

  it('lets owners change every role', async () => {
    await guest.post(`${await invite()}/join`).expect(200);
    const path = `${workspace}/members/${await idOf(1)}`;
    for (const role of ['VIEWER', 'COMMENTER', 'CREATOR', 'OWNER', 'EDITOR']) {
      await owner.patch(path).send({ role }).expect(204);
      expect(await roles()).toEqual(['OWNER', role]);
    }
    await owner.patch(path).send({ role: 'MEMBER' }).expect(400);
    await guest.patch(path).send({ role: 'OWNER' }).expect(403);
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

    // The link they came with does not let them in again.
    await guest.post(`${link}/join`).expect(404);
    await guest.post(`${await invite()}/join`).expect(200);
    await guest.delete(`${workspace}/members/${await idOf(1)}`).expect(204);
    expect(await roles()).toEqual(['OWNER']);
  });

  it('gives nobody their old role back', async () => {
    const link = await invite('CREATOR');
    await guest.post(`${link}/join`).expect(200);
    const path = `${workspace}/members/${await idOf(1)}`;
    await owner.patch(path).send({ role: 'VIEWER' }).expect(204);
    await guest.delete(path).expect(204);
    await guest.post(`${link}/join`).expect(404);
  });

  it('shows email addresses only to those who work in it', async () => {
    await guest.post(`${await invite('VIEWER')}/join`).expect(200);
    const emails = async (client: TestClient) =>
      (await team(client)).members.map(({ email }) => email);
    const all = await emails(owner);
    expect(all).toEqual([expect.stringContaining('@'), expect.stringContaining('@')]);
    expect(await emails(guest)).toEqual([null, all[1]]);
    await owner.patch(`${workspace}/members/${await idOf(1)}`).send({ role: 'EDITOR' });
    expect(await emails(guest)).toEqual(all);
  });

  it('always keeps an owner', async () => {
    const me = await idOf(0);
    await owner.delete(`${workspace}/members/${me}`).expect(400);
    await owner.patch(`${workspace}/members/${me}`).send({ role: 'CREATOR' }).expect(400);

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
    await guest.put(`${workspace}/invite`).send({ role: 'EDITOR' }).expect(404);
    await guest.delete(`${workspace}/members/${await idOf(0)}`).expect(404);
  });
});
