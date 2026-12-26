import { idParam } from '@gridbase/shared';
import {
  Controller,
  Get,
  Header,
  Injectable,
  Param,
  Query,
  UseGuards,
  UseInterceptors,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { AllowAnonymous } from '@thallesp/nestjs-better-auth';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { ConcurrencyInterceptor, tooMany } from '../common/limits.js';
import { RateLimiter } from '../common/rate-limiter.js';
import { moreQuery, viewQuery, type MoreQuery, type ViewQuery } from './interfaces.controller.js';
import { InterfacesService } from './interfaces.service.js';

const MINUTE = 60_000;
const VIEWS_PER_MINUTE = 60;

/** Limits each visitor. Guessing links is hopeless, but pages with many records cost time. */
@Injectable()
export class VisitorGuard implements CanActivate {
  private readonly limiter = new RateLimiter();

  canActivate(context: ExecutionContext): boolean {
    const { ip } = context.switchToHttp().getRequest<Request>();
    const { count, retryAfter } = this.limiter.hit(`${ip}`, MINUTE);
    if (count <= VIEWS_PER_MINUTE) return true;
    const response = context.switchToHttp().getResponse<Response>();
    throw tooMany(response, retryAfter, 'Too many requests. Wait a minute and try again.');
  }
}

@Injectable()
export class LinkConcurrency extends ConcurrencyInterceptor {
  protected override ownerOf = (request: Request) => String(request.params.token);
}

const shareToken = z.string().regex(/^[0-9a-f]{48}$/, 'Invalid link');
const Token = () => Param('token', { schema: shareToken });

/** Published pages for anyone who has the link. Everything here only reads. */
@AllowAnonymous()
@UseGuards(VisitorGuard)
@UseInterceptors(LinkConcurrency)
@Controller('shared/:token')
export class SharedInterfacesController {
  constructor(private readonly interfaces: InterfacesService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  view(@Token() token: string, @Query({ schema: viewQuery }) { page }: ViewQuery) {
    return this.interfaces.view({ shareToken: token }, undefined, page);
  }

  @Get(':pageId/:elementId')
  @Header('Cache-Control', 'no-store')
  viewMore(
    @Token() token: string,
    @Param('pageId', { schema: idParam }) pageId: string,
    @Param('elementId', { schema: idParam }) elementId: string,
    @Query({ schema: moreQuery }) { cursor }: MoreQuery,
  ) {
    return this.interfaces.viewMore({ shareToken: token }, pageId, elementId, cursor);
  }
}
