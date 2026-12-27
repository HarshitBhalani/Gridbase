import type { Field, FormContent, FormDetail, OpenForm, RecordPage } from '@gridbase/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Pool } from 'pg';
import { PG_POOL } from '../src/database/pg-pool.js';
import { newBase } from './support/api-key.js';
import { newClient, signedInClient, startApp, type TestClient } from './support/app.js';

describe('forms', () => {
  let app: NestExpressApplication;
  let owner: TestClient;
  let baseId: string;
  let tableId: string;
  let name: Field;
  let status: Field;
  let agreed: Field;
  let form: FormDetail;

  beforeAll(async () => {
    app = await startApp();
    owner = await signedInClient(app);
    ({ baseId, tableId } = await newBase(owner));
    const field = async (body: object): Promise<Field> =>
      (await owner.post(`/api/tables/${tableId}/fields`).send(body).expect(201)).body;
    status = await field({ name: 'Secret status', type: 'SELECT', choices: [{ name: 'Open' }] });
    agreed = await field({ name: 'Agreed', type: 'CHECKBOX' });
    name = (await owner.get(`/api/tables/${tableId}`).expect(200)).body.fields[0];
    form = (await owner.post('/api/forms').send({ name: 'Contact', tableId }).expect(201)).body;
  });

  afterAll(async () => {
    await app.close();
  });

  const records = async () =>
    ((await owner.get(`/api/tables/${tableId}/records`).expect(200)).body as RecordPage).records;
  const share = async (shared: boolean): Promise<FormDetail> =>
    (await owner.put(`/api/forms/${form.id}/share`).send({ shared }).expect(200)).body;
  const save = (content: Partial<FormContent>) =>
    owner
      .patch(`/api/forms/${form.id}`)
      .send({ content: { ...form.content, ...content } })
      .expect(200);
  const link = (token: string | null) => `/api/open-forms/${token}`;

  it('start closed and ask for every field', async () => {
    expect(form).toMatchObject({ name: 'Contact', tableId, token: null });
    expect(form.content.questions.map(({ fieldId }) => fieldId)).toEqual(
      (await owner.get(`/api/tables/${tableId}`)).body.fields.map(({ id }: Field) => id),
    );
    expect((await owner.get(`/api/bases/${baseId}/forms`).expect(200)).body).toEqual([form]);
  });

  it('take answers from people without an account', async () => {
    const questions = [
      { fieldId: name.id, label: 'Your name', help: 'As on your card', required: true },
      { fieldId: status.id, label: 'State', help: '', required: false },
    ];
    await save({ questions });
    const { token } = await share(true);
    const visitor = newClient(app);
    const response = await visitor.get(link(token)).expect(200);
    const open = response.body as OpenForm;
    expect(open.questions.map(({ label }) => label)).toEqual(['Your name', 'State']);
    // Nothing else about the table.
    expect(response.text).not.toContain('Secret status');
    expect(response.text).not.toContain('Agreed');

    const answer = (values: object, more = {}) =>
      visitor.post(link(token)).send({ values, ...more });
    const values = { [name.id]: 'Asha', [status.id]: status.choices[0]!.id };
    const before = (await records()).length;
    await answer(values).expect(204);
    expect((await records()).slice(before)).toMatchObject([{ values }]);

    expect((await answer({}).expect(400)).body.message).toBe('Your name: An answer is needed');
    await answer({ [name.id]: '   ' }).expect(400);
    await answer({ [name.id]: 'x'.repeat(10_001) }).expect(400);
    await answer({ ...values, [status.id]: 'opt_0000000000000000' }).expect(400);
    // A field that the form does not ask for cannot be set.
    await answer({ ...values, [agreed.id]: true }).expect(400);
    // Spam looks as if it was sent.
    await answer(values, { website: 'http://spam.example' }).expect(204);
    expect(await records()).toHaveLength(before + 1);
  });

  it('can need a ticked checkbox, and forget deleted fields', async () => {
    const question = { label: '', help: '', required: true };
    const gone = { ...question, fieldId: 'fld_0000000000000000' };
    await save({ questions: [{ ...question, fieldId: agreed.id }, gone] });
    const { token } = await share(true);
    const visitor = newClient(app);
    const { questions } = (await visitor.get(link(token)).expect(200)).body as OpenForm;
    expect(questions.map(({ label }) => label)).toEqual(['Agreed']);
    await visitor
      .post(link(token))
      .send({ values: { [agreed.id]: false } })
      .expect(400);
    await visitor
      .post(link(token))
      .send({ values: { [agreed.id]: true } })
      .expect(204);
  });

  it('ask for all kinds of cells that a stranger can fill in', async () => {
    const own = await newBase(owner);
    const field = (body: object): Promise<Field> => own.send(`tables/${own.tableId}/fields`, body);
    const choices = [{ name: 'Web' }, { name: 'Print' }];
    const tags = await field({ name: 'Tags', type: 'MULTISELECT', choices });
    const at = await field({ name: 'At', type: 'DATETIME' });
    const stars = await field({
      name: 'Stars',
      type: 'NUMBER',
      options: { format: 'rating', max: 3 },
    });
    await field({ name: 'Friend', type: 'LINK', options: { tableId: own.tableId } });
    for (const type of ['USER', 'FILES', 'AUTONUMBER', 'CREATED_AT']) {
      await field({ name: type, type });
    }
    const made: FormDetail = await own.send('forms', { name: 'Feedback', tableId: own.tableId });
    const { fields } = (await owner.get(`/api/tables/${own.tableId}`).expect(200)).body;
    // A page that was changed by hand cannot ask for more.
    const questions = (fields as Field[]).map(({ id }) => ({
      fieldId: id,
      label: '',
      help: '',
      required: id === stars.id,
    }));
    expect(made.content.questions.map(({ fieldId }) => fieldId)).toEqual([
      fields[0].id,
      tags.id,
      at.id,
      stars.id,
    ]);
    await owner
      .patch(`/api/forms/${made.id}`)
      .send({ content: { ...made.content, questions } })
      .expect(200);
    const shared = await owner.put(`/api/forms/${made.id}/share`).send({ shared: true });
    const visitor = newClient(app);
    const { body, text } = await visitor.get(link(shared.body.token)).expect(200);
    const open = body as OpenForm;
    expect(open.questions.map(({ label }) => label)).toEqual(['Name', 'Tags', 'At', 'Stars']);
    expect(open.questions[3]!.options).toEqual({ format: 'rating', max: 3 });
    expect(text).not.toContain(own.tableId);

    const answer = (values: object) => visitor.post(link(shared.body.token)).send({ values });
    const values = {
      [tags.id]: [tags.choices[1]!.id],
      [at.id]: '2026-12-31T09:30:00.000Z',
      [stars.id]: 3,
    };
    expect((await answer({ ...values, [stars.id]: 0 }).expect(400)).body.message).toBe(
      'Stars: An answer is needed',
    );
    await answer({ ...values, [stars.id]: 4 }).expect(400);
    await answer({ ...values, [tags.id]: ['opt_0000000000000000'] }).expect(400);
    await answer({ ...values, [at.id]: 'soon' }).expect(400);
    await answer(values).expect(204);
    const { records } = (await owner.get(`/api/tables/${own.tableId}/records`)).body as RecordPage;
    expect(records).toMatchObject([{ values }]);
    const { rows } = await app
      .get<Pool>(PG_POOL)
      .query(`SELECT created_by AS "by" FROM data."${own.tableId}"`);
    expect(rows).toEqual([{ by: made.id }]);
  });

  it('limit how much a visitor can send', async () => {
    const { token } = await share(true);
    const visitor = newClient(app);
    const send = () => visitor.post(link(token)).send({ values: { [agreed.id]: true } });
    for (let count = 0; count < 10; count++) await send().expect(204);
    const refused = await send().expect(429);
    expect(Number(refused.headers['retry-after'])).toBeGreaterThan(0);
    // Others can go on.
    await newClient(app)
      .post(link(token))
      .send({ values: { [agreed.id]: true } })
      .expect(204);
  });

  it('get a new link after they were closed', async () => {
    const { token } = await share(true);
    await share(false);
    await newClient(app).get(link(token)).expect(404);
    await newClient(app).post(link(token)).send({ values: {} }).expect(404);
    expect((await share(true)).token).not.toBe(token);
    await newClient(app)
      .get(link('0'.repeat(48)))
      .expect(404);
    await newClient(app).get(link('short')).expect(400);
  });

  it('belong to the members of the workspace', async () => {
    const stranger = await signedInClient(app);
    await stranger.get(`/api/bases/${baseId}/forms`).expect(404);
    await stranger.post('/api/forms').send({ name: 'Mine', tableId }).expect(404);
    await stranger.patch(`/api/forms/${form.id}`).send({ name: 'Mine' }).expect(404);
    await stranger.put(`/api/forms/${form.id}/share`).send({ shared: true }).expect(404);
    await stranger.delete(`/api/forms/${form.id}`).expect(404);
    await newClient(app).get(`/api/bases/${baseId}/forms`).expect(401);
    await owner.delete(`/api/forms/${form.id}`).expect(204);
    expect((await owner.get(`/api/bases/${baseId}/forms`)).body).toEqual([]);
  });
});
