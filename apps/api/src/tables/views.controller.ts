import {
  createViewInput,
  idParam,
  updateViewInput,
  type CreateViewInput,
  type UpdateViewInput,
} from '@gridbase/shared';
import { Body, Controller, Delete, HttpCode, Param, Patch, Post } from '@nestjs/common';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import { ViewsService } from './views.service.js';

const Id = () => Param('id', { schema: idParam });

/** Views are read together with their table. */
@Controller()
export class ViewsController {
  constructor(private readonly views: ViewsService) {}

  @Post('tables/:id/views')
  create(
    @Session() { user }: UserSession,
    @Id() id: string,
    @Body({ schema: createViewInput }) body: CreateViewInput,
  ) {
    return this.views.create(user.id, id, body);
  }

  @Patch('views/:id')
  update(
    @Session() { user }: UserSession,
    @Id() id: string,
    @Body({ schema: updateViewInput }) body: UpdateViewInput,
  ) {
    return this.views.update(user.id, id, body);
  }

  @Delete('views/:id')
  @HttpCode(204)
  remove(@Session() { user }: UserSession, @Id() id: string) {
    return this.views.remove(user.id, id);
  }
}
