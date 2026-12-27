import {
  createPageInput,
  elementDataInput,
  idParam,
  listRecordsQuery,
  nameInput,
  pageOrderInput,
  shareInput,
  updatePageInput,
  type CreatePageInput,
  type ElementDataInput,
  type NameInput,
  type PageOrderInput,
  type ShareInput,
  type UpdatePageInput,
} from '@gridbase/shared';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UseInterceptors,
} from '@nestjs/common';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import { z } from 'zod';
import { RecordQueue } from '../common/limits.js';
import { InterfacesService } from './interfaces.service.js';

const Id = () => Param('id', { schema: idParam });

export const viewQuery = z.strictObject({ page: idParam.optional() });
export type ViewQuery = z.infer<typeof viewQuery>;
export const moreQuery = z.strictObject({ cursor: listRecordsQuery.shape.cursor.unwrap() });
export type MoreQuery = z.infer<typeof moreQuery>;

@Controller()
export class InterfacesController {
  constructor(private readonly interfaces: InterfacesService) {}

  @Get('bases/:id/interfaces')
  list(@Session() { user }: UserSession, @Id() id: string) {
    return this.interfaces.list(user.id, id);
  }

  @Post('bases/:id/interfaces')
  create(
    @Session() { user }: UserSession,
    @Id() id: string,
    @Body({ schema: nameInput }) body: NameInput,
  ) {
    return this.interfaces.create(user.id, id, body.name);
  }

  /** Reads only. POST, because an element does not fit in a URL. */
  @Post('bases/:id/element-data')
  @UseInterceptors(RecordQueue)
  @HttpCode(200)
  preview(
    @Session() { user }: UserSession,
    @Id() id: string,
    @Body({ schema: elementDataInput }) body: ElementDataInput,
  ) {
    return this.interfaces.preview(user.id, id, body);
  }

  @Patch('interfaces/:id')
  rename(
    @Session() { user }: UserSession,
    @Id() id: string,
    @Body({ schema: nameInput }) body: NameInput,
  ) {
    return this.interfaces.rename(user.id, id, body.name);
  }

  @Delete('interfaces/:id')
  @HttpCode(204)
  remove(@Session() { user }: UserSession, @Id() id: string) {
    return this.interfaces.remove(user.id, id);
  }

  @Put('interfaces/:id/share')
  share(
    @Session() { user }: UserSession,
    @Id() id: string,
    @Body({ schema: shareInput }) body: ShareInput,
  ) {
    return this.interfaces.share(user.id, id, body.shared);
  }

  @Get('interfaces/:id/view')
  @UseInterceptors(RecordQueue)
  view(
    @Session() { user }: UserSession,
    @Id() id: string,
    @Query({ schema: viewQuery }) { page }: ViewQuery,
  ) {
    return this.interfaces.view({ userId: user.id }, id, page);
  }

  @Get('interfaces/:id/view/:pageId/:elementId')
  @UseInterceptors(RecordQueue)
  viewMore(
    @Session() { user }: UserSession,
    @Id() id: string,
    @Param('pageId', { schema: idParam }) pageId: string,
    @Param('elementId', { schema: idParam }) elementId: string,
    @Query({ schema: moreQuery }) { cursor }: MoreQuery,
  ) {
    return this.interfaces.viewMore({ userId: user.id }, pageId, elementId, cursor, id);
  }

  @Post('interfaces/:id/pages')
  createPage(
    @Session() { user }: UserSession,
    @Id() id: string,
    @Body({ schema: createPageInput }) body: CreatePageInput,
  ) {
    return this.interfaces.createPage(user.id, id, body);
  }

  @Put('interfaces/:id/page-order')
  @HttpCode(204)
  reorderPages(
    @Session() { user }: UserSession,
    @Id() id: string,
    @Body({ schema: pageOrderInput }) body: PageOrderInput,
  ) {
    return this.interfaces.reorderPages(user.id, id, body.pageIds);
  }

  @Get('pages/:id')
  getPage(@Session() { user }: UserSession, @Id() id: string) {
    return this.interfaces.getPage(user.id, id);
  }

  @Patch('pages/:id')
  updatePage(
    @Session() { user }: UserSession,
    @Id() id: string,
    @Body({ schema: updatePageInput }) body: UpdatePageInput,
  ) {
    return this.interfaces.updatePage(user.id, id, body);
  }

  @Put('pages/:id/published')
  publishPage(@Session() { user }: UserSession, @Id() id: string) {
    return this.interfaces.publishPage(user.id, id);
  }

  @Delete('pages/:id/published')
  unpublishPage(@Session() { user }: UserSession, @Id() id: string) {
    return this.interfaces.unpublishPage(user.id, id);
  }

  @Delete('pages/:id/draft')
  discardDraft(@Session() { user }: UserSession, @Id() id: string) {
    return this.interfaces.discardDraft(user.id, id);
  }

  @Delete('pages/:id')
  @HttpCode(204)
  removePage(@Session() { user }: UserSession, @Id() id: string) {
    return this.interfaces.removePage(user.id, id);
  }
}
