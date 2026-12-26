// Creates .env, or adds the settings it is missing. Existing values are never changed.
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';

const root = join(import.meta.dirname, '..');
const target = join(root, '.env');
const generated = { BETTER_AUTH_SECRET: () => randomBytes(32).toString('base64url') };

const example = readFileSync(join(root, '.env.example'), 'utf8');
const current = existsSync(target) ? readFileSync(target, 'utf8') : '';
const known = parseEnv(current);

const missing = Object.entries(parseEnv(example)).filter(([key]) => !(key in known));
if (missing.length > 0) {
  const lines = missing.map(([key, value]) => `${key}=${generated[key]?.() ?? value}`);
  const start = current && !current.endsWith('\n') ? `${current}\n` : current;
  writeFileSync(target, `${start}${lines.join('\n')}\n`, { mode: 0o600 });
  console.log(`.env: added ${missing.map(([key]) => key).join(', ')}`);
}
