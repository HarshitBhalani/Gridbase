import { createApiKeyInput, idParam, type CreateApiKeyInput } from '@gridbase/shared';
import { Body, Controller, Delete, Get, Header, HttpCode, Param, Post } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import { ApiKeysService } from './api-keys.service.js';

const Id = () => Param('id', { schema: idParam });

/** Used by the web app, with a login. A key cannot create or revoke keys. */
@ApiExcludeController()
@Controller()
export class ApiKeysController {
  constructor(private readonly keys: ApiKeysService) {}

  @Get('bases/:id/api-keys')
  list(@Session() { user }: UserSession, @Id() id: string) {
    return this.keys.list(user.id, id);
  }

  @Post('bases/:id/api-keys')
  @Header('Cache-Control', 'no-store')
  create(
    @Session() { user }: UserSession,
    @Id() id: string,
    @Body({ schema: createApiKeyInput }) body: CreateApiKeyInput,
  ) {
    return this.keys.create(user.id, id, body);
  }

  @Delete('api-keys/:id')
  @HttpCode(204)
  revoke(@Session() { user }: UserSession, @Id() id: string) {
    return this.keys.revoke(user.id, id);
  }

  @Get('bases/:id/api-activity')
  activity(@Session() { user }: UserSession, @Id() id: string) {
    return this.keys.activity(user.id, id);
  }
}
