import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Readable } from 'node:stream';
import type { Attachment, CellValue } from '@gridbase/shared';
import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Request } from 'express';
import { newId } from '../common/id.js';
import { ENV } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { TablesService, type Scope } from '../tables/tables.service.js';
import { inUse, tablesOf } from '../workspaces/roles.js';
import { readContent, typeOf } from './content.js';
import type { Storage } from './storage.js';

export const STORAGE = Symbol('STORAGE');

const MB = 1_000_000;
const HOUR = 60 * 60;
const attachment = { id: true, name: true, type: true, size: true } as const;

const isFiles = (value: CellValue): value is Attachment[] =>
  Array.isArray(value) && value.every((item) => typeof item === 'object' && 'size' in item);

export interface OpenedFile {
  file: Attachment;
  content: Readable;
}

@Injectable()
export class FilesService {
  /** Null when this server has no place for files. */
  readonly maxBytes: number | null;
  private readonly key: Buffer;

  constructor(
    private readonly prisma: PrismaService,
    private readonly tables: TablesService,
    @Inject(STORAGE) private readonly storage: Storage | null,
    @Inject(ENV) private readonly env: Env,
  ) {
    this.maxBytes = storage && env.MAX_FILE_MB * MB;
    this.key = createHmac('sha256', env.BETTER_AUTH_SECRET).update('links to files').digest();
  }

  /** Keeps the body of the request. It belongs to no record until one is changed to have it. */
  async upload(scope: Scope, tableId: string, name: string, body: Request): Promise<Attachment> {
    if (!this.storage || !this.maxBytes) {
      throw new ForbiddenException('This server has no storage for files');
    }
    const { baseId } = (await this.tables.find(scope, tableId, 'edit')).table;
    const content = await readContent(body, this.maxBytes);
    if (content.length === 0) throw new BadRequestException('This file is empty');
    await this.requireSpace(baseId, content.length);

    // First the row, so that no content is ever left behind without one.
    const file = await this.prisma.file.create({
      data: { id: newId('file'), tableId, name, type: typeOf(content), size: content.length },
      select: attachment,
    });
    try {
      await this.storage.save(file.id, content);
    } catch (error) {
      await this.prisma.file.deleteMany({ where: { id: file.id } });
      throw error;
    }
    return file;
  }

  open(userId: string, id: string): Promise<OpenedFile> {
    return this.read({ id, table: tablesOf(userId) });
  }

  /** For whoever has a link made by `withLink`. */
  openLink(id: string, expires: string, signature: string): Promise<OpenedFile> {
    const expected = Buffer.from(this.sign(id, expires));
    const given = Buffer.from(signature);
    const valid = given.length === expected.length && timingSafeEqual(given, expected);
    if (!valid || Number(expires) < Date.now() / 1000) {
      throw new ForbiddenException('This link no longer works');
    }
    return this.read({ id, table: inUse });
  }

  /** The link works for one to two hours, and stays the same for an hour so browsers can cache. */
  withLink(file: Attachment, origin = ''): Attachment {
    const expires = String((Math.floor(Date.now() / 1000 / HOUR) + 2) * HOUR);
    const query = new URLSearchParams({ expires, signature: this.sign(file.id, expires) });
    return { ...file, url: `${origin}/api/open-files/${file.id}?${query.toString()}` };
  }

  /** Adds links to the files of a cell, and leaves other values as they are. */
  withLinks(value: CellValue, origin?: string): CellValue {
    return isFiles(value) ? value.map((file) => this.withLink(file, origin)) : value;
  }

  private async read(where: Prisma.FileWhereInput): Promise<OpenedFile> {
    const file = await this.prisma.file.findFirst({ where, select: attachment });
    const content = file && (await this.storage?.read(file.id));
    if (!content) throw new NotFoundException('File not found');
    return { file, content };
  }

  private sign(id: string, expires: string) {
    return createHmac('sha256', this.key).update(`${id} ${expires}`).digest('base64url');
  }

  private async requireSpace(baseId: string, size: number) {
    const { _sum: used } = await this.prisma.file.aggregate({
      where: { table: { base: { workspace: { bases: { some: { id: baseId } } } } } },
      _sum: { size: true },
    });
    if ((used.size ?? 0) + size > this.env.MAX_STORAGE_MB * MB) {
      throw new ForbiddenException(
        `The files of a workspace can have up to ${this.env.MAX_STORAGE_MB} MB together`,
      );
    }
  }
}
