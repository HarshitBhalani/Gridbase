import type { Field, TableDetail } from '@gridbase/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaService } from '../src/database/prisma.service.js';
import { newBase } from './support/api-key.js';
import { signedInClient, startApp, type TestClient } from './support/app.js';
import { KEY, startClaude } from './support/claude.js';

const MODEL = 'claude-opus-5-6';

describe('ai', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let claude: Awaited<ReturnType<typeof startClaude>>;
  let owner: TestClient;
  let base: Awaited<ReturnType<typeof newBase>>;

  beforeAll(async () => {
    claude = await startClaude();
    vi.stubEnv('CLAUDE_API_URL', claude.url);
    // What the server itself is logged in with is never used.
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-ant-of-the-server');
    vi.stubEnv('ANTHROPIC_AUTH_TOKEN', 'token-of-the-server');
    app = await startApp();
    prisma = app.get(PrismaService);
  });
  beforeEach(async () => {
    owner = await signedInClient(app);
    base = await newBase(owner);
    claude.asked = [];
    claude.cancelled = 0;
    claude.reply = () => ({});
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    claude.stop();
    await app.close();
  });

  const settings = (workspaceId = base.workspaceId) => `/api/workspaces/${workspaceId}/ai`;
  /** Without a key, only the model changes. */
  const connect = (key: string | null = KEY, model: string = MODEL) =>
    owner.put(settings()).send({ key: key ?? undefined, model });

  async function join(workspaceId: string) {
    const member = await signedInClient(app);
    const { body } = await owner
      .put(`/api/workspaces/${workspaceId}/invite`)
      .send({ role: 'CREATOR' })
      .expect(200);
    await member.post(`/api/invites/${body.invite.token}/join`).expect(200);
    return member;
  }

  describe('the key of a workspace', () => {
    it('is checked, kept unreadable and never shown again', async () => {
      const none = { connection: null, canChange: true };
      expect((await owner.get(settings()).expect(200)).body).toEqual(none);

      const refused = await connect('sk-ant-wrong').expect(400);
      expect(refused.body.message).toMatch('does not accept this key');
      expect((await owner.get(settings())).body).toEqual(none);

      const { body, text } = await connect().expect(200);
      expect(body).toEqual({ connection: { model: MODEL, hint: '1234' }, canChange: true });
      expect(text).not.toContain(KEY);
      const { workspaceId } = base;
      const stored = await prisma.aiConnection.findUniqueOrThrow({ where: { workspaceId } });
      expect(JSON.stringify(stored)).not.toMatch(/sk-ant|1234/);
    });

    it('is not sent anywhere when it is something else', async () => {
      claude.headers = {};
      await connect('sk-proj-of-another-service').expect(400);
      await connect('sk-ant-with space').expect(400);
      expect(claude.headers).toEqual({});
    });

    it('stays when only the model changes', async () => {
      expect((await connect(null).expect(400)).body.message).toBe('Enter a key');
      await connect().expect(200);
      const { body } = await connect(null, 'claude-sonnet-5-6').expect(200);
      expect(body.connection).toEqual({ model: 'claude-sonnet-5-6', hint: '1234' });

      const refused = await connect(null, 'claude-haiku-5-5').expect(400);
      expect(refused.body.message).toMatch('cannot use the chosen model');
      expect((await owner.get(settings())).body.connection.model).toBe('claude-sonnet-5-6');
      await connect(KEY, 'gpt-5').expect(400);
    });

    it('is in the hands of the owners', async () => {
      await connect().expect(200);
      const member = await join(base.workspaceId);
      expect((await member.get(settings()).expect(200)).body).toEqual({
        connection: { model: MODEL, hint: null },
        canChange: false,
      });
      await member.put(settings()).send({ key: KEY, model: MODEL }).expect(403);
      await member.delete(settings()).expect(403);

      const stranger = await signedInClient(app);
      await stranger.get(settings()).expect(404);
      await stranger.put(settings()).send({ key: KEY, model: MODEL }).expect(404);
      await stranger.delete(settings()).expect(404);
      await stranger.post(`${settings()}/plan`).send({ description: 'Clients' }).expect(404);
      expect(claude.asked).toEqual([]);

      await owner.delete(settings()).expect(204);
      expect((await member.get(settings())).body.connection).toBeNull();
      const { body } = await member.post(`${settings()}/plan`).send({ description: 'Clients' });
      expect(body.message).toBe('Connect Claude to this workspace first');
    });

    it('cannot be tried out without end, and goes with its workspace', async () => {
      for (let count = 0; count < 10; count++) await connect().expect(200);
      await connect().expect(429);
      await owner.delete(`/api/workspaces/${base.workspaceId}`).expect(204);
      const left = await prisma.aiConnection.count({ where: { workspaceId: base.workspaceId } });
      expect(left).toBe(0);
    });
  });

  describe('a plan', () => {
    const plan = (description = 'Clients of my studio') =>
      owner.post(`${settings()}/plan`).send({ description });
    const answer = {
      name: 'Studio',
      tables: [
        {
          name: 'Clients',
          fields: [{ name: 'Stage', type: 'SELECT', choices: ['Lead', 'Customer'] }],
          records: [['Harbor Coffee', 'Lead']],
        },
      ],
    };

    it('comes from the chosen model, and creates nothing', async () => {
      await connect().expect(200);
      claude.reply = () => ({ answer });
      const { body } = await plan().expect(200);
      expect(body).toEqual({
        name: 'Studio',
        tables: [
          {
            name: 'Clients',
            fields: [{ name: 'Stage', type: 'SELECT', choices: ['Lead', 'Customer'] }],
            rows: [['Harbor Coffee', 'Lead']],
          },
        ],
      });
      const [asked] = claude.asked;
      expect(asked).toMatchObject({ model: MODEL, fallbacks: 'default' });
      expect(asked!.output_config).toMatchObject({
        effort: 'medium',
        format: { type: 'json_schema' },
      });
      expect(asked!.messages).toHaveLength(1);
      expect(asked!.messages[0]!.content).toContain('Clients of my studio');
      expect(asked!.system).not.toContain('Clients of my studio');
      expect((await owner.get('/api/bases')).body).toHaveLength(1);
    });

    it('can have formats and links', async () => {
      await connect().expect(200);
      const none = { choices: [], format: null, currency: null, linksTo: null };
      const client = { ...none, name: 'Client', type: 'LINK', linksTo: 'Clients' };
      const price = { ...none, name: 'Price', type: 'NUMBER', format: 'currency', currency: 'EUR' };
      const orders = {
        name: 'Orders',
        fields: [client, price],
        records: [['First', 'Harbor Coffee', '12.5']],
      };
      claude.reply = () => ({ answer: { ...answer, tables: [...answer.tables, orders] } });
      const { body } = await plan().expect(200);
      expect(body.tables[1]).toEqual({
        name: 'Orders',
        fields: [
          { name: 'Client', type: 'LINK', choices: [], linksTo: 'Clients' },
          {
            name: 'Price',
            type: 'NUMBER',
            choices: [],
            options: { format: 'currency', currency: 'EUR' },
          },
        ],
        rows: [['First', ['Harbor Coffee'], 12.5]],
      });
    });

    it('needs a description that makes sense', async () => {
      await connect().expect(200);
      await plan('  ').expect(400);
      await plan('x'.repeat(2001)).expect(400);
      expect(claude.asked).toEqual([]);
      claude.reply = () => ({ answer: { name: '', tables: [] } });
      expect((await plan('hello').expect(400)).body.message).toMatch('nothing to keep track of');
    });

    it('says what went wrong', async () => {
      await connect().expect(200);
      const failure = (status: number, type: string, message: string, details?: object) => ({
        status,
        body: { type: 'error', error: { type, message, details } },
      });
      const credit = 'Your credit balance is too low';
      const cases = [
        [{ stopReason: 'refusal' }, 400, 'declined'],
        [{ stopReason: 'refusal', answer: 'half of' }, 400, 'declined'],
        [{ stopReason: 'max_tokens', answer }, 503, 'not complete'],
        [{ stopReason: 'schema_enforcement_failed', answer }, 503, 'not complete'],
        [{ answer: { name: 'Studio' } }, 503, 'not complete'],
        [{}, 503, 'not complete'],
        [failure(401, 'authentication_error', 'x'), 400, 'does not accept this key'],
        [failure(402, 'billing_error', credit), 400, `Anthropic answered: ${credit}`],
        [failure(429, 'rate_limit_error', 'x'), 503, 'too many requests'],
        [
          failure(429, 'rate_limit_error', 'Limit reached', {
            type: 'rate_limit_error',
            error_code: 'enforced_spend_limit_reached',
          }),
          400,
          'Anthropic answered: Limit reached',
        ],
        [failure(529, 'overloaded_error', 'x'), 503, 'cannot be reached'],
      ] as const;
      for (const [reply, status, message] of cases) {
        claude.reply = () => reply;
        const { body } = await plan().expect(status);
        expect(body.message).toContain(message);
      }
    });

    it('is not paid for when nobody waits for it', async () => {
      await connect().expect(200);
      claude.reply = () => new Promise(() => {});
      const waiting = plan();
      waiting.catch(() => {});
      await vi.waitFor(() => expect(claude.asked).toHaveLength(1));
      waiting.abort();
      await vi.waitFor(() => expect(claude.cancelled).toBe(1));
    });
  });

  describe('filling in a field', () => {
    let table: TableDetail;
    let ids: string[];
    const fieldNamed = (name: string) => table.fields.find((field) => field.name === name)!;

    beforeEach(async () => {
      const path = `/api/tables/${base.tableId}`;
      await base.send(`tables/${base.tableId}/fields`, { name: 'Notes', type: 'TEXT' });
      const choices = [{ name: 'Hot' }, { name: 'Cold' }];
      await base.send(`tables/${base.tableId}/fields`, { name: 'Mood', type: 'SELECT', choices });
      table = (await owner.get(path).expect(200)).body;
      const { body } = await owner
        .post(`${path}/records`)
        .send({
          records: ['One', 'Two', 'Three'].map((name) => ({
            values: {
              [fieldNamed('Name').id]: name,
              [fieldNamed('Notes').id]: `Secret of ${name}`,
            },
          })),
        })
        .expect(201);
      ids = body.map(({ id }: { id: string }) => id);
    });

    const fill = (input: object = {}, client = owner) =>
      client.post(`/api/tables/${base.tableId}/fill`).send({
        fieldId: fieldNamed('Mood').id,
        instruction: 'How warm is it?',
        readFieldIds: [fieldNamed('Name').id],
        recordIds: ids,
        ...input,
      });

    it('answers with values that fit, and saves nothing', async () => {
      await connect().expect(200);
      claude.reply = () => ({
        answer: {
          cells: [
            { record: 2, value: 'Cold' },
            { record: 3, value: null },
            { record: 9, value: 'Hot' },
          ],
        },
      });
      const cold = fieldNamed('Mood').choices[1]!.id;
      const { body } = await fill().expect(200);
      expect(body).toEqual({ cells: [{ id: ids[1], value: cold }] });

      const [{ messages, output_config: config }] = claude.asked as [(typeof claude.asked)[0]];
      expect(config.effort).toBe('low');
      expect(JSON.stringify(config.format.schema)).toContain('["Hot","Cold"]');
      expect(messages[0]!.content).toContain('{"record":2,"values":{"Name":"Two"}}');
      // Only the chosen fields leave the server, and no IDs.
      expect(messages[0]!.content).not.toMatch(/Secret|rec_|fld_|opt_/);

      const { body: page } = await owner.post(`/api/tables/${table.id}/records/query`).send({});
      const mood = fieldNamed('Mood').id;
      const moods = page.records.map(
        ({ values }: { values: Record<string, unknown> }) => values[mood],
      );
      expect(moods).toEqual([null, null, null]);
    });

    it('works for several choices, but not for what Gridbase works out', async () => {
      await connect().expect(200);
      const path = `tables/${base.tableId}/fields`;
      const choices = [{ name: 'Web' }, { name: 'Print' }];
      const tags = await base.send(path, { name: 'Tags', type: 'MULTISELECT', choices });
      claude.reply = () => ({ answer: { cells: [{ value: ['print', 'Radio'], record: 1 }] } });
      const { body } = await fill({ fieldId: tags.id }).expect(200);
      expect(body).toEqual({ cells: [{ id: ids[0], value: [tags.choices[1].id] }] });

      const number = await base.send(path, { name: 'No.', type: 'AUTONUMBER' });
      const refused = await fill({ fieldId: number.id }).expect(400);
      expect(refused.body.message).toMatch('Gridbase works out No.');
      expect(claude.asked).toHaveLength(1);
    });

    it('works for members, with fields and records of this table', async () => {
      await connect().expect(200);
      claude.reply = () => ({ answer: { cells: [] } });
      const member = await join(base.workspaceId);
      await fill({}, member).expect(200);
      await fill({}, await signedInClient(app)).expect(404);

      const other = await newBase(owner);
      const { body } = await owner.get(`/api/tables/${other.tableId}`).expect(200);
      const foreign = (body.fields as Field[])[0]!.id;
      await fill({ fieldId: foreign }).expect(404);
      await fill({ readFieldIds: [foreign] }).expect(404);
      await fill({ readFieldIds: [] }).expect(400);
      await fill({ recordIds: Array.from({ length: 11 }, () => ids[0]) }).expect(400);
      expect(claude.asked).toHaveLength(1);

      const [record] = await other.send(`tables/${other.tableId}/records`, {
        records: [{ values: {} }],
      });
      expect((await fill({ recordIds: [record.id] }).expect(200)).body).toEqual({ cells: [] });
      expect(claude.asked).toHaveLength(1);
    });

    it('needs a key', async () => {
      expect((await fill().expect(400)).body.message).toMatch('Connect Claude');
    });

    it('can take only so much of the time of the server', async () => {
      await connect().expect(200);
      claude.reply = () => new Promise(() => {});
      const running = Array.from({ length: 4 }, () => fill());
      for (const request of running) request.catch(() => {});
      await vi.waitFor(() => expect(claude.asked).toHaveLength(4));
      await fill().expect(429);
      for (const request of running) request.abort();
      await vi.waitFor(() => expect(claude.cancelled).toBe(4));
      claude.reply = () => ({ answer: { cells: [] } });
      await vi.waitFor(() => fill().expect(200));
    });
  });
});
