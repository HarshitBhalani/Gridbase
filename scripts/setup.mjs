import { copyFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const target = join(root, '.env');

if (!existsSync(target)) {
  copyFileSync(join(root, '.env.example'), target);
  console.log('Created .env from .env.example');
}
