import { can, WORKSPACE_ROLES, type Right, type WorkspaceRole } from '@gridbase/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { newId } from '../src/common/id.js';
import { apiClient, newBase } from './support/api-key.js';
import { newClient, signedInClient, startApp, type TestClient } from './support/app.js';

const BINARY = 'application/octet-stream';

describe('Roles', () => {
  let app: NestExpressApplication;
  let owner: TestClient;

  beforeAll(async () => {
    app = await startApp();
    owner = await signedInClient(app);
  });
  afterAll(() => app.close());

  /** A base with one of everything. The form and the interface have a public link. */
  async function newWorld() {
    const base = await newBase(owner);
    const { workspaceId, baseId, tableId, send, newKey } = base;
    const put = async (path: string, body: object) =>
      (await owner.put(`/api/${path}`).send(body).expect(200)).body;
    const photos = await send(`tables/${tableId}/fields`, { name: 'Photos', type: 'FILES' });
    const { body: file } = await owner
      .post(`/api/tables/${tableId}/files?name=a.txt`)
      .set('Content-Type', BINARY)
      .send('a')
      .expect(201);
    const [record] = await send(`tables/${tableId}/records`, {
      records: [{ values: { [photos.id]: [file] } }],
    });
    const { body: table } = await owner.get(`/api/tables/${tableId}`).expect(200);
    const view = await send(`tables/${tableId}/views`, { name: 'All', view: {} });
    const form = await send('forms', { name: 'Contact', tableId });
    const { token } = await put(`forms/${form.id}/share`, { shared: true });
    const shop = await send(`bases/${baseId}/interfaces`, { name: 'Shop' });
    const { shareToken } = await put(`interfaces/${shop.id}/share`, { shared: true });
    const pageId = shop.pages[0].id as string;
    const element = {
      id: newId('pag'),
      type: 'list',
      title: '',
      width: 12,
      height: 'medium',
      tableId,
      fields: [photos.id],
      editable: true,
    };
    await owner
      .patch(`/api/pages/${pageId}`)
      .send({ draft: { elements: [element] } })
      .expect(200);
    await put(`pages/${pageId}/published`, {});
    const automation = await send('automations', { name: 'Tell', tableId });
    const { body: team } = await owner.get(`/api/workspaces/${workspaceId}/team`).expect(200);
    return {
      ...base,
      element,
      pageId,
      key: await newKey(),
      fieldId: photos.id as string,
      fieldIds: table.fields.map(({ id }: { id: string }) => id) as string[],
      fileId: file.id as string,
      recordId: record.id as string,
      viewId: view.id as string,
      formId: form.id as string,
      formLink: `open-forms/${token}`,
      interfaceId: shop.id as string,
      shareLink: `shared/${shareToken}`,
      automationId: automation.id as string,
      ownerId: team.members[0].id as string,
      /** Undefined for someone who is not in the workspace. */
      person: async (role: WorkspaceRole | undefined) => {
        if (role === 'OWNER') return owner;
        const client = await signedInClient(app);
        if (role) {
          const { invite } = await put(`workspaces/${workspaceId}/invite`, { role });
          await client.post(`/api/invites/${invite.token}/join`).expect(200);
        }
        return client;
      },
    };
  }
  type World = Awaited<ReturnType<typeof newWorld>>;

  type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';
  /** The last part is the answer to those with the right, where that is not a success. */
  type Attempt = [Right, Method, string, object?, number?];

  /** In an order that works for owners: what is deleted comes last. */
  function attempts(world: World): Attempt[] {
    const { workspaceId, baseId, tableId, recordId, viewId, formId, interfaceId, pageId } = world;
    const { automationId, fieldId, fieldIds, fileId, element, key, ownerId } = world;
    const workspace = `workspaces/${workspaceId}`;
    const base = `bases/${baseId}`;
    const table = `tables/${tableId}`;
    const page = `pages/${pageId}`;
    const made = `interfaces/${interfaceId}`;
    const automation = `automations/${automationId}`;
    const name = { name: 'New name' };
    const fill = { fieldId: fieldIds[0], instruction: 'x', readFieldIds: [fieldIds[0]] };
    return [
      ['read', 'get', workspace],
      ['read', 'get', `${workspace}/team`],
      ['read', 'get', `${workspace}/ai`],
      ['read', 'get', base],
      ['read', 'put', `${base}/use`, { opened: true }],
      ['read', 'get', table],
      ['read', 'get', `${table}/records`],
      ['read', 'post', `${table}/records/query`, {}],
      ['read', 'get', `${table}/records/${recordId}/activity`],
      ['read', 'get', `files/${fileId}`],
      ['read', 'get', `${base}/forms`],
      ['read', 'get', `${base}/interfaces`],
      ['read', 'get', page],
      ['read', 'get', `${made}/view`],
      ['read', 'get', `${base}/automations`],
      ['read', 'get', `${automation}/runs`],

      ['comment', 'post', `${table}/records/${recordId}/comments`, { text: 'Nice' }],

      ['edit', 'post', `${table}/records`, { records: [{ values: {} }] }],
      ['edit', 'patch', `${table}/records`, { records: [{ id: recordId, values: {} }] }],
      ['edit', 'post', `${table}/records/delete`, { ids: [recordId] }],
      ['edit', 'post', `${table}/records/restore`, { ids: [recordId] }],
      ['edit', 'post', `${table}/files?name=b.txt`],
      ['edit', 'post', `${table}/fill`, { ...fill, recordIds: [recordId] }, 400],
      ['edit', 'post', `${table}/views`, { name: 'Mine', view: {} }],
      ['edit', 'patch', `views/${viewId}`, name],
      ['edit', 'delete', `views/${viewId}`],
      ['edit', 'get', `${base}/trash`],

      ['build', 'post', `${workspace}/bases`, name],
      ['build', 'post', `${workspace}/ai/plan`, { description: 'Clients' }, 400],
      ['build', 'patch', base, name],
      ['build', 'post', `${base}/tables`, name],
      ['build', 'patch', table, name],
      ['build', 'put', `${table}/field-order`, { fieldIds }],
      ['build', 'post', `${table}/fields`, { name: 'Price', type: 'NUMBER' }],
      ['build', 'patch', `fields/${fieldId}`, name],
      ['build', 'post', 'forms', { ...name, tableId }],
      ['build', 'patch', `forms/${formId}`, name],
      ['build', 'put', `forms/${formId}/share`, { shared: false }],
      ['build', 'delete', `forms/${formId}`],
      ['build', 'post', `${base}/element-data`, { element }],
      ['build', 'post', `${base}/interfaces`, name],
      ['build', 'patch', made, name],
      ['build', 'put', `${made}/share`, { shared: false }],
      ['build', 'put', `${made}/page-order`, { pageIds: [pageId] }],
      ['build', 'post', `${made}/pages`, name],
      ['build', 'patch', page, name],
      ['build', 'put', `${page}/published`],
      ['build', 'delete', `${page}/draft`],
      ['build', 'delete', `${page}/published`],
      ['build', 'delete', page],
      ['build', 'delete', made],
      ['build', 'post', 'automations', { ...name, tableId }],
      ['build', 'patch', automation, name],
      ['build', 'post', `${automation}/test`, {}, 400],
      ['build', 'post', `${automation}/runs/${newId('run')}/repeat`, {}, 404],
      ['build', 'delete', automation],
      ['build', 'delete', `fields/${fieldId}`],
      ['build', 'delete', table],

      ['manage', 'patch', workspace, name],
      ['manage', 'put', `${workspace}/invite`, { role: 'VIEWER' }],
      ['manage', 'delete', `${workspace}/invite`],
      ['manage', 'patch', `${workspace}/members/${ownerId}`, { role: 'OWNER' }],
      ['manage', 'delete', `${workspace}/members/${ownerId}`, undefined, 400],
      ['manage', 'put', `${workspace}/ai`, { model: 'claude-opus-5-6' }, 400],
      ['manage', 'delete', `${workspace}/ai`],
      ['manage', 'get', `${base}/api-keys`],
      ['manage', 'post', `${base}/api-keys`, { ...name, access: 'READ', expiresInDays: null }],
      ['manage', 'get', `${base}/api-activity`],
      ['manage', 'delete', `api-keys/${key.id}`],

      ['build', 'delete', base],
      ['manage', 'delete', workspace],
    ];
  }

  it.each([...WORKSPACE_ROLES, undefined])(
    'decide what someone may do: %s',
    async (role) => {
      const world = await newWorld();
      const person = await world.person(role);
      const got: string[] = [];
      const expected: string[] = [];
      for (const [right, method, path, body, answer] of attempts(world)) {
        const request = person[method](`/api/${path}`);
        const { status } = await (path.includes('/files?')
          ? request.set('Content-Type', BINARY).send('b')
          : request.send(body));
        got.push(`${method} ${path}: ${status < 300 ? 'ok' : status}`);
        const allowed = answer ?? 'ok';
        expected.push(`${method} ${path}: ${!role ? 404 : can(role, right) ? allowed : 403}`);
      }
      expect(got).toEqual(expected);
    },
    60_000,
  );

  it('decide what pages and automations show', async () => {
    const { person, baseId, tableId, interfaceId, automationId } = await newWorld();
    const url = 'https://example.com/hooks/only-for-builders';
    const owner = await person('OWNER');
    await owner
      .patch(`/api/automations/${automationId}`)
      .send({ settings: { event: 'created', fieldIds: [], url } })
      .expect(200);
    for (const role of WORKSPACE_ROLES) {
      const client = await person(role);
      const view = await client.get(`/api/interfaces/${interfaceId}/view`).expect(200);
      expect(view.body.page.elements[0].editIn).toBe(can(role, 'edit') ? tableId : null);
      const { body } = await client.get(`/api/bases/${baseId}/automations`).expect(200);
      expect(body[0].secret).toEqual(can(role, 'build') ? expect.any(String) : null);
      expect(body[0].settings.url).toBe(can(role, 'build') ? url : 'https://example.com/…');
    }
  });

  it('are explained when they are not enough', async () => {
    const { person, tableId } = await newWorld();
    const viewer = await person('VIEWER');
    const { body } = await viewer.patch(`/api/tables/${tableId}`).send({ name: 'x' }).expect(403);
    expect(body.message).toBe(
      'Only owners and creators can do this. An owner can change your role.',
    );
  });

  it('leave nothing of the trash within reach', async () => {
    const world = await newWorld();
    const { baseId, tableId, workspaceId } = world;
    const visitor = newClient(app);
    const program = apiClient(app, world.key.key);
    const api = `v1/bases/${baseId}`;
    const { body } = await program.get(`/api/${api}/tables/${tableId}/records`).expect(200);
    const fileLink = body.records[0].values.Photos[0].url.replace(
      `${process.env.WEB_URL}/api/`,
      '',
    );
    const visits: Record<string, [TestClient, string]> = {
      base: [owner, `bases/${baseId}`],
      keys: [owner, `bases/${baseId}/api-keys`],
      page: [owner, `pages/${world.pageId}`],
      view: [owner, `interfaces/${world.interfaceId}/view`],
      sharedView: [visitor, world.shareLink],
      apiBase: [program, api],
      table: [owner, `tables/${tableId}`],
      runs: [owner, `automations/${world.automationId}/runs`],
      form: [visitor, world.formLink],
      file: [owner, `files/${world.fileId}`],
      fileLink: [visitor, fileLink],
      apiTable: [program, `${api}/tables/${tableId}`],
    };
    const answers = async () => {
      const entries = Object.entries(visits).map(async ([name, [client, path]]) => {
        return [name, (await client.get(`/api/${path}`)).status] as const;
      });
      return Object.fromEntries(await Promise.all(entries));
    };
    const all = (status: number) =>
      Object.fromEntries(Object.keys(visits).map((name) => [name, status]));
    const restore = (kind: string, id: string) =>
      owner.post('/api/trash/restore').send({ kind, id }).expect(204);
    expect(await answers()).toEqual(all(200));

    await owner.delete(`/api/tables/${tableId}`).expect(204);
    const inBase = { base: 200, keys: 200, page: 200, view: 200, sharedView: 200, apiBase: 200 };
    expect(await answers()).toEqual({ ...all(404), ...inBase });
    for (const kind of ['forms', 'automations']) {
      expect((await owner.get(`/api/bases/${baseId}/${kind}`).expect(200)).body).toEqual([]);
    }
    expect((await program.get(`/api/${api}`)).body.tables).toEqual([]);
    await owner.patch(`/api/views/${world.viewId}`).send({ name: 'x' }).expect(404);
    await owner.patch(`/api/forms/${world.formId}`).send({ name: 'x' }).expect(404);
    await visitor.post(`/api/${world.formLink}`).send({ values: {} }).expect(404);
    await restore('table', tableId);
    expect(await answers()).toEqual(all(200));

    await owner.delete(`/api/bases/${baseId}`).expect(204);
    expect(await answers()).toEqual({ ...all(404), apiBase: 401, apiTable: 401 });
    expect((await program.get(`/api/${api}`)).body.message).toBe('Wrong API key');
    expect((await owner.get(`/api/workspaces/${workspaceId}`)).body.bases).toEqual([]);
    await owner.delete(`/api/api-keys/${world.key.id}`).expect(404);
    await restore('base', baseId);
    expect(await answers()).toEqual(all(200));
  });
});
