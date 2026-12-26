import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  // Hosts such as Render provide PORT; API_PORT is the local name.
  PORT: z.coerce.number().int().min(1).max(65535).optional(),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  /** Address people open in the browser. */
  WEB_URL: z.url({ protocol: /^https?$/ }),
  BETTER_AUTH_SECRET: z.string().min(32),
  /** Set to "false" to stop new people from creating accounts. */
  ALLOW_SIGN_UP: z.stringbool().default(true),
  /** Shared with the web app. When set, only requests that come through the web app are answered. */
  PROXY_SECRET: z.string().min(32).optional(),
  API_RATE_PER_SECOND: z.coerce.number().int().min(1).default(10),
  API_RATE_PER_DAY: z.coerce.number().int().min(1).default(10_000),
  API_WRONG_KEYS_PER_MINUTE: z.coerce.number().int().min(1).default(20),
  TRUSTED_PROXIES: z
    .string()
    .default('')
    .transform((value) =>
      value
        .split(',')
        .map((entry) => entry.trim())
        .filter(Boolean),
    ),
});

export type Env = z.infer<typeof envSchema> & { port: number };

export function parseEnv(source: NodeJS.ProcessEnv): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    // Names and reasons only: values may be secrets.
    const problems = result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid environment variables:\n${problems.join('\n')}`);
  }
  return { ...result.data, port: result.data.PORT ?? result.data.API_PORT };
}

export function loadEnv(): Env {
  const file = join(import.meta.dirname, '../../../../.env');
  if (existsSync(file)) process.loadEnvFile(file);
  return parseEnv(process.env);
}
