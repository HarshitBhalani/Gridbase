import type { CreateApiKeyInput, CreatedApiKey } from '@gridbase/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { newClient, type TestClient } from './app.js';

/** A base with one table, and a function to create keys for it. */
export async function newBase(owner: TestClient) {
  const send = async (path: string, body: object) =>
    (await owner.post(`/api/${path}`).send(body).expect(201)).body;
  const workspace = await send('workspaces', { name: 'Agency' });
  const base = await send(`workspaces/${workspace.id}/bases`, { name: 'CRM' });
  const table = await send(`bases/${base.id}/tables`, { name: 'Orders' });
  return {
    workspaceId: workspace.id as string,
    baseId: base.id as string,
    tableId: table.id as string,
    send,
    newKey: (input: Partial<CreateApiKeyInput> = {}): Promise<CreatedApiKey> =>
      send(`bases/${base.id}/api-keys`, {
        name: 'Website',
        access: 'WRITE',
        expiresInDays: null,
        ...input,
      }),
  };
}

/** A program without a login that sends an API key. */
export const apiClient = (app: NestExpressApplication, key: string) =>
  newClient(app).set('Authorization', `Bearer ${key}`);
