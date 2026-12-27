import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { isPublic } from './addresses.js';
import { explain, post, secretOf, signedHeaders } from './webhook.js';

describe('isPublic', () => {
  it.each(['1.1.1.1', '8.8.8.8', '172.15.0.1', '192.167.1.1', '2606:4700:4700::1111'])(
    'accepts %s',
    (address) => expect(isPublic(address)).toBe(true),
  );
  it.each([
    '0.0.0.0',
    '10.1.2.3',
    '100.64.0.1',
    '127.0.0.1',
    '169.254.169.254',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.1.1',
    '224.0.0.1',
    '255.255.255.255',
    '::',
    '::1',
    '::ffff:10.0.0.1',
    '64:ff9b::a00:1',
    'fc00::1',
    'fd12:3456::1',
    'fe80::1',
    'ff02::1',
    '2002:a00:1::',
    '2001:db8::1',
    'localhost',
  ])('refuses %s', (address) => expect(isPublic(address)).toBe(false));
});

describe('post', () => {
  it('never reaches private addresses, whatever they are called', async () => {
    let requests = 0;
    const server = createServer((_, response) => {
      requests++;
      response.writeHead(204).end();
    }).listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    const { port } = server.address() as AddressInfo;
    try {
      // The last ones are other ways to write 127.0.0.1.
      for (const host of ['127.0.0.1', 'localhost', '2130706433', '0x7f.1', '[::ffff:7f00:1]']) {
        const error: unknown = await post(`http://${host}:${port}/`, '{}', {}, false).catch(
          (reason: unknown) => reason,
        );
        expect(explain(error)).toBe('This address is not on the public internet');
      }
      expect(requests).toBe(0);
      expect(await post(`http://127.0.0.1:${port}/`, '{}', {}, true)).toBe(204);
    } finally {
      server.close();
    }
  });
});

describe('signedHeaders', () => {
  it('follows the standard', () => {
    // The example of https://github.com/standard-webhooks/standard-webhooks
    const key = Buffer.from('MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw', 'base64');
    expect(secretOf(key)).toBe('whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw');
    expect(
      signedHeaders(
        key,
        'msg_p5jXN8AQM9LWM0D4loKWxJek',
        '{"test": 2432232314}',
        new Date(1614265330 * 1000),
      ),
    ).toEqual({
      'Webhook-Id': 'msg_p5jXN8AQM9LWM0D4loKWxJek',
      'Webhook-Timestamp': '1614265330',
      'Webhook-Signature': 'v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=',
    });
  });
});
