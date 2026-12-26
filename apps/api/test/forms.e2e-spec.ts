import type { Field, FormContent, FormDetail, OpenForm, RecordPage } from '@gridbase/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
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
