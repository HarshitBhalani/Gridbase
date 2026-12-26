import { mkdir, open, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import type { ReadableStream } from 'node:stream/web';
import { Logger, ServiceUnavailableException } from '@nestjs/common';
import { AwsClient } from 'aws4fetch';
import type { Env } from '../config/env.js';

/** Keeps the content of files, by file ID. */
export interface Storage {
  save(id: string, content: Buffer): Promise<void>;
  /** Undefined when there is no such file. */
  read(id: string): Promise<Readable | undefined>;
  /** Does nothing when there is no such file. */
  remove(id: string): Promise<void>;
}

const LOCAL_FOLDER = join(import.meta.dirname, '../../../../.data/files');

/**
 * Null when there is no place for files. A server on the internet needs a setting for that: many
 * hosts empty their disk at every restart.
 */
export function createStorage(env: Env): Storage | null {
  const { S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY } = env;
  if (S3_ENDPOINT && S3_BUCKET && S3_ACCESS_KEY_ID && S3_SECRET_ACCESS_KEY) {
    const client = new AwsClient({
      service: 's3',
      region: env.S3_REGION,
      accessKeyId: S3_ACCESS_KEY_ID,
      secretAccessKey: S3_SECRET_ACCESS_KEY,
      retries: 2,
    });
    return new BucketStorage(client, `${S3_ENDPOINT.replace(/\/+$/, '')}/${S3_BUCKET}`);
  }
  if (env.FILES_DIR) return new FolderStorage(env.FILES_DIR);
  return env.NODE_ENV === 'production' ? null : new FolderStorage(LOCAL_FOLDER);
}

class FolderStorage implements Storage {
  constructor(private readonly folder: string) {}

  async save(id: string, content: Buffer) {
    await mkdir(this.folder, { recursive: true });
    await writeFile(join(this.folder, id), content, { flag: 'wx' });
  }

  async read(id: string) {
    try {
      const file = await open(join(this.folder, id));
      return file.createReadStream();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw error;
    }
  }

  async remove(id: string) {
    await rm(join(this.folder, id), { force: true });
  }
}

const TIMEOUT = 30_000;

/** Amazon S3, Cloudflare R2, Backblaze B2, MinIO and others. */
class BucketStorage implements Storage {
  private readonly logger = new Logger('FileStorage');

  constructor(
    private readonly client: AwsClient,
    private readonly url: string,
  ) {}

  async save(id: string, content: Buffer) {
    await this.send('PUT', id, new Uint8Array(content));
  }

  async read(id: string) {
    const { status, body } = await this.send('GET', id);
    return status === 404 || !body ? undefined : Readable.fromWeb(body as ReadableStream);
  }

  async remove(id: string) {
    await this.send('DELETE', id);
  }

  private async send(method: string, id: string, body?: Uint8Array<ArrayBuffer>) {
    let problem: string;
    try {
      const signal = AbortSignal.timeout(TIMEOUT);
      const response = await this.client.fetch(`${this.url}/${id}`, { method, body, signal });
      if (response.ok || (response.status === 404 && method !== 'PUT')) return response;
      // The start of the answer names the reason, such as a wrong key. It has no secrets.
      problem = `${response.status} ${(await response.text()).slice(0, 300)}`;
    } catch (error) {
      problem = error instanceof Error ? error.message : String(error);
    }
    this.logger.error(`${method} failed: ${problem}`);
    throw new ServiceUnavailableException('The file storage does not answer. Try again later.');
  }
}
