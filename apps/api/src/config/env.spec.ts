import { parseEnv } from './env.js';

const valid = {
  DATABASE_URL: 'postgresql://user:s3cret@localhost:5433/db',
  WEB_URL: 'http://localhost:3000',
  BETTER_AUTH_SECRET: 'x'.repeat(32),
};

function errorFor(env: NodeJS.ProcessEnv) {
  try {
    parseEnv(env);
  } catch (error) {
    return String(error);
  }
  throw new Error('expected parseEnv to throw');
}

describe('parseEnv', () => {
  it('applies defaults', () => {
    expect(parseEnv(valid)).toMatchObject({
      NODE_ENV: 'development',
      port: 4000,
      TRUSTED_PROXIES: [],
    });
  });

  it('prefers the PORT given by the host', () => {
    expect(parseEnv({ ...valid, PORT: '10000', API_PORT: '4000' }).port).toBe(10000);
  });

  it('splits the trusted proxies', () => {
    expect(parseEnv({ ...valid, TRUSTED_PROXIES: '127.0.0.1, ::1,' }).TRUSTED_PROXIES).toEqual([
      '127.0.0.1',
      '::1',
    ]);
  });

  it('reads whether people can sign up', () => {
    expect(parseEnv(valid).ALLOW_SIGN_UP).toBe(true);
    expect(parseEnv({ ...valid, ALLOW_SIGN_UP: 'false' }).ALLOW_SIGN_UP).toBe(false);
    expect(errorFor({ ...valid, ALLOW_SIGN_UP: 'maybe' })).toContain('ALLOW_SIGN_UP');
  });

  it('names every missing setting', () => {
    const message = errorFor({});
    for (const key of Object.keys(valid)) expect(message).toContain(key);
  });

  it('rejects a short auth secret', () => {
    expect(errorFor({ ...valid, BETTER_AUTH_SECRET: 'short' })).toContain('BETTER_AUTH_SECRET');
  });

  it('does not print the rejected value', () => {
    const message = errorFor({ ...valid, DATABASE_URL: 'mysql://user:s3cret@localhost/db' });
    expect(message).toContain('DATABASE_URL');
    expect(message).not.toContain('s3cret');
  });
});
