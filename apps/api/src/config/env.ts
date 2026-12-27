import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';

const s3Settings = [
  'S3_ENDPOINT',
  'S3_BUCKET',
  'S3_ACCESS_KEY_ID',
  'S3_SECRET_ACCESS_KEY',
] as const;

const envSchema = z
  .object({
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
    /** Lets automations send to private addresses, which is only safe among people you trust. */
    PRIVATE_WEBHOOKS: z.stringbool().optional(),
    /** Where files are kept: in a bucket that speaks the S3 protocol, or in a folder. */
    S3_ENDPOINT: z.url({ protocol: /^https?$/ }).optional(),
    S3_BUCKET: z.string().min(1).optional(),
    S3_REGION: z.string().min(1).default('auto'),
    S3_ACCESS_KEY_ID: z.string().min(1).optional(),
    S3_SECRET_ACCESS_KEY: z.string().min(1).optional(),
    FILES_DIR: z.string().min(1).optional(),
    /** The web app passes on requests of up to 10 MB. */
    MAX_FILE_MB: z.coerce.number().int().min(1).max(10).default(4),
    /** All files of a workspace together. */
    MAX_STORAGE_MB: z.coerce.number().int().min(1).default(500),
    TRUSTED_PROXIES: z
      .string()
      .default('')
      .transform((value) =>
        value
          .split(',')
          .map((entry) => entry.trim())
          .filter(Boolean),
      ),
  })
  .superRefine((env, context) => {
    const missing = s3Settings.filter((name) => env[name] === undefined);
    if (missing.length === 0 || missing.length === s3Settings.length) return;
    for (const name of missing) {
      context.addIssue({ code: 'custom', path: [name], message: 'Set all S3 settings or none' });
    }
  });

export type Env = z.infer<typeof envSchema> & {
  port: number;
  /** Whether automations may send to this computer and to private networks. */
  privateWebhooks: boolean;
};

export function parseEnv(source: NodeJS.ProcessEnv): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    // Names and reasons only: values may be secrets.
    const problems = result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid environment variables:\n${problems.join('\n')}`);
  }
  const { data } = result;
  return {
    ...data,
    port: data.PORT ?? data.API_PORT,
    // On a real server, strangers could use it to reach what only the server can reach.
    privateWebhooks: data.PRIVATE_WEBHOOKS ?? data.NODE_ENV !== 'production',
  };
}

export function loadEnv(): Env {
  const file = join(import.meta.dirname, '../../../../.env');
  if (existsSync(file)) process.loadEnvFile(file);
  return parseEnv(process.env);
}
