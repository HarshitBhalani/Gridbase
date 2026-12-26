import { parseEnv } from './env.js';

const DATABASE_URL = 'postgresql://user:s3cret@localhost:5433/db';

describe('parseEnv', () => {
  it('applies defaults', () => {
    expect(parseEnv({ DATABASE_URL })).toMatchObject({ NODE_ENV: 'development', port: 4000 });
  });

  it('prefers the PORT given by the host', () => {
    expect(parseEnv({ DATABASE_URL, PORT: '10000', API_PORT: '4000' }).port).toBe(10000);
  });

  it('rejects a missing database URL', () => {
    expect(() => parseEnv({})).toThrow(/DATABASE_URL/);
  });

  it('does not print the rejected value', () => {
    let message = '';
    try {
      parseEnv({ DATABASE_URL: 'mysql://user:s3cret@localhost/db' });
    } catch (error) {
      message = String(error);
    }
    expect(message).toContain('DATABASE_URL');
    expect(message).not.toContain('s3cret');
  });
});
