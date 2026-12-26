import type { SavedView, TableWithViews } from '@gridbase/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { newBase } from './support/api-key.js';
import { signedInClient, startApp, type TestClient } from './support/app.js';

describe('saved views', () => {
  let app: NestExpressApplication;
  let owner: TestClient;
  let table: string;
  let fieldId: string;

  beforeAll(async () => {
    app = await startApp();
    owner = await signedInClient(app);
    table = `/api/tables/${(await newBase(owner)).tableId}`;
    fieldId = (await owner.get(table).expect(200)).body.fields[0].id;
  });

  afterAll(async () => {
    await app.close();
  });

  const views = async () => ((await owner.get(table).expect(200)).body as TableWithViews).views;

  it('can be created, changed and deleted', async () => {
    const view = {
      search: 'web',
      filter: { match: 'any', conditions: [{ fieldId, operator: 'contains', value: 'a' }] },
      sort: [{ fieldId, direction: 'desc' }],
    };
    const made = await owner.post(`${table}/views`).send({ name: 'Mine', view }).expect(201);
    const { id } = made.body as SavedView;
    expect(await views()).toEqual([{ id, name: 'Mine', view, layout: {} }]);

    await owner.patch(`/api/views/${id}`).send({ name: 'Ours' }).expect(200);
    expect(await views()).toEqual([{ id, name: 'Ours', view, layout: {} }]);
    await owner
      .patch(`/api/views/${id}`)
      .send({ view: { search: 'x' } })
      .expect(200);
    expect(await views()).toEqual([{ id, name: 'Ours', view: { search: 'x' }, layout: {} }]);

    // Renaming leaves the layout alone.
    const layout = { type: 'kanban', stackBy: fieldId, hidden: ['fld_0000000000000000'] };
    await owner.patch(`/api/views/${id}`).send({ layout }).expect(200);
    await owner.patch(`/api/views/${id}`).send({ name: 'Tall' }).expect(200);
    expect(await views()).toEqual([{ id, name: 'Tall', view: { search: 'x' }, layout }]);
    await owner
      .patch(`/api/views/${id}`)
      .send({ layout: { type: 'wall' } })
      .expect(400);

    await owner.delete(`/api/views/${id}`).expect(204);
    await owner.delete(`/api/views/${id}`).expect(404);
    expect(await views()).toEqual([]);
  });

  it('must fit the table', async () => {
    const wrong = [
      { filter: { conditions: [{ fieldId, operator: 'gt', value: 'a' }] } },
      { sort: [{ fieldId: 'fld_0000000000000000' }] },
      { unknown: true },
    ];
    for (const view of wrong) {
      await owner.post(`${table}/views`).send({ name: 'Wrong', view }).expect(400);
    }
    const made = await owner.post(`${table}/views`).send({ name: 'Ok', view: {} }).expect(201);
    await owner.patch(`/api/views/${made.body.id}`).send({ view: wrong[0] }).expect(400);
    await owner.patch(`/api/views/${made.body.id}`).send({}).expect(400);
  });

  it('are hidden from other users', async () => {
    const stranger = await signedInClient(app);
    const made = await owner.post(`${table}/views`).send({ name: 'Secret', view: {} }).expect(201);
    await stranger.post(`${table}/views`).send({ name: 'X', view: {} }).expect(404);
    await stranger.patch(`/api/views/${made.body.id}`).send({ name: 'X' }).expect(404);
    await stranger.delete(`/api/views/${made.body.id}`).expect(404);
  });
});
