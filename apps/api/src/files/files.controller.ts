import {
  IMAGE_TYPES,
  idParam,
  uploadQuery,
  type Attachment,
  type UploadQuery,
} from '@gridbase/shared';
import {
  Controller,
  Get,
  Injectable,
  Param,
  Post,
  Query,
  Req,
  Res,
  StreamableFile,
  UseInterceptors,
} from '@nestjs/common';
import { AllowAnonymous, Session, type UserSession } from '@thallesp/nestjs-better-auth';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { ConcurrencyInterceptor, tooMany } from '../common/limits.js';
import { RateLimiter } from '../common/rate-limiter.js';
import { FilesService, type OpenedFile } from './files.service.js';

const Id = () => Param('id', { schema: idParam });
const MINUTE = 60_000;
const UPLOADS_PER_MINUTE = 60;
/** A page can show many pictures at once. */
const VISITS_PER_MINUTE = 600;

const linkQuery = z.strictObject({
  expires: z.string().regex(/^\d{1,12}$/),
  signature: z.string().max(100),
});
type LinkQuery = z.infer<typeof linkQuery>;

@Injectable()
export class UserConcurrency extends ConcurrencyInterceptor {
  protected override ownerOf = (request: Request) =>
    (request as Request & { user: { id: string } }).user.id;
}

@Controller()
export class FilesController {
  private readonly limiter = new RateLimiter();

  constructor(private readonly files: FilesService) {}

  /** The body is the file itself. */
  @Post('tables/:id/files')
  @UseInterceptors(UserConcurrency)
  upload(
    @Session() { user }: UserSession,
    @Id() id: string,
    @Query({ schema: uploadQuery }) { name }: UploadQuery,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<Attachment> {
    this.limit(response, `user ${user.id}`, UPLOADS_PER_MINUTE);
    return this.files.upload({ userId: user.id }, id, name, request);
  }

  @Get('files/:id')
  async open(
    @Session() { user }: UserSession,
    @Id() id: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    return send(response, await this.files.open(user.id, id));
  }

  @Get('open-files/:id')
  @AllowAnonymous()
  async openLink(
    @Id() id: string,
    @Query({ schema: linkQuery }) { expires, signature }: LinkQuery,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.limit(response, `address ${request.ip}`, VISITS_PER_MINUTE);
    const opened = await this.files.openLink(id, expires, signature);
    // These links are made for other sites.
    response.set('Cross-Origin-Resource-Policy', 'cross-origin');
    return send(response, opened);
  }

  private limit(response: Response, key: string, perMinute: number) {
    const { count, retryAfter } = this.limiter.hit(key, MINUTE);
    if (count > perMinute) throw tooMany(response, retryAfter, 'Too many files. Wait a minute.');
  }
}

/** Only images open in the browser. Anything else could be a page that acts as part of Gridbase. */
function send(response: Response, { file, content }: OpenedFile): StreamableFile {
  const isImage = IMAGE_TYPES.includes(file.type);
  // The content behind an ID never changes.
  response.set('Cache-Control', 'private, max-age=3600');
  response.set('Content-Security-Policy', "default-src 'none'; sandbox");
  return new StreamableFile(content, {
    type: isImage ? file.type : 'application/octet-stream',
    length: file.size,
    disposition: `${isImage ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeName(file.name)}`,
  });
}

const encodeName = (name: string) =>
  encodeURIComponent(name).replace(
    /['()*]/g,
    (character) => `%${character.charCodeAt(0).toString(16)}`,
  );
