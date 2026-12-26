import { idParam } from '@gridbase/shared';
import { Controller, Get, Header, Param, Query, UseGuards, UseInterceptors } from '@nestjs/common';
import { AllowAnonymous } from '@thallesp/nestjs-better-auth';
import { LinkConcurrency, Token, VisitorGuard } from '../common/visitors.js';
import { moreQuery, viewQuery, type MoreQuery, type ViewQuery } from './interfaces.controller.js';
import { InterfacesService } from './interfaces.service.js';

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
