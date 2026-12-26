import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { text } from 'node:stream/consumers';
import { parseEnv } from '../config/env.js';
import { createStorage } from './storage.js';

const env = (settings: Record<string, string>) =>
  parseEnv({
    DATABASE_URL: 'postgresql://localhost/gridbase',
    WEB_URL: 'http://localhost:3000',
    BETTER_AUTH_SECRET: 'x'.repeat(32),
    ...settings,
  });

describe('createStorage', () => {
  it('needs a setting on a real server, because the disk may not last', () => {
    expect(createStorage(env({ NODE_ENV: 'production' }))).toBeNull();
    expect(createStorage(env({ NODE_ENV: 'development' }))).not.toBeNull();
    expect(createStorage(env({ NODE_ENV: 'production', FILES_DIR: '/files' }))).not.toBeNull();
  });

  it('talks to a bucket with signed requests', async () => {
    const stored = new Map<string, string>();
    const requests: IncomingMessage[] = [];
    let failures = 1;
    const server = createServer((request, response) => {
      requests.push(request);
      void text(request).then((body) => {
        if (failures-- > 0) return response.writeHead(500).end();
        if (request.method === 'PUT') stored.set(request.url!, body);
        if (request.method === 'DELETE') stored.delete(request.url!);
        const found = stored.get(request.url!);
        return response.writeHead(found === undefined ? 404 : 200).end(found);
      });
    }).listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    const storage = createStorage(
      env({
        NODE_ENV: 'production',
        S3_ENDPOINT: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`,
        S3_BUCKET: 'pictures',
        S3_ACCESS_KEY_ID: 'key',
        S3_SECRET_ACCESS_KEY: 'secret',
      }),
    )!;

    try {
      // Tries again after a failure of the storage.
      await storage.save('file_1', Buffer.from('hello'));
      expect(stored).toEqual(new Map([['/pictures/file_1', 'hello']]));
      expect(requests).toHaveLength(2);
      expect(requests[1]!.headers.authorization).toMatch(
        /^AWS4-HMAC-SHA256 Credential=key\/\d{8}\/auto\/s3\/aws4_request, /,
      );
      expect(await text((await storage.read('file_1'))!)).toBe('hello');
      await storage.remove('file_1');
      await storage.remove('file_1');
      expect(await storage.read('file_1')).toBeUndefined();
    } finally {
      server.close();
    }
  });
});
