import {
  createFormInput,
  idParam,
  shareInput,
  updateFormInput,
  type CreateFormInput,
  type ShareInput,
  type UpdateFormInput,
} from '@gridbase/shared';
import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put } from '@nestjs/common';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import { FormsService } from './forms.service.js';

const Id = () => Param('id', { schema: idParam });

@Controller()
export class FormsController {
  constructor(private readonly forms: FormsService) {}

  @Get('bases/:id/forms')
  list(@Session() { user }: UserSession, @Id() baseId: string) {
    return this.forms.list(user.id, baseId);
  }

  @Post('forms')
  create(
    @Session() { user }: UserSession,
    @Body({ schema: createFormInput }) body: CreateFormInput,
  ) {
    return this.forms.create(user.id, body);
  }

  @Patch('forms/:id')
  update(
    @Session() { user }: UserSession,
    @Id() id: string,
    @Body({ schema: updateFormInput }) body: UpdateFormInput,
  ) {
    return this.forms.update(user.id, id, body);
  }

  @Put('forms/:id/share')
  share(
    @Session() { user }: UserSession,
    @Id() id: string,
    @Body({ schema: shareInput }) { shared }: ShareInput,
  ) {
    return this.forms.share(user.id, id, shared);
  }

  @Delete('forms/:id')
  @HttpCode(204)
  remove(@Session() { user }: UserSession, @Id() id: string) {
    return this.forms.remove(user.id, id);
  }
}
