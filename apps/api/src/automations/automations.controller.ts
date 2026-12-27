import {
  createAutomationInput,
  idParam,
  updateAutomationInput,
  type CreateAutomationInput,
  type UpdateAutomationInput,
} from '@gridbase/shared';
import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Res } from '@nestjs/common';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import type { Response } from 'express';
import { tooMany } from '../common/limits.js';
import { RateLimiter } from '../common/rate-limiter.js';
import { AutomationsService } from './automations.service.js';

const Id = () => Param('id', { schema: idParam });
const MINUTE = 60_000;
const SENT_BY_HAND_PER_MINUTE = 20;

@Controller()
export class AutomationsController {
  private readonly limiter = new RateLimiter();

  constructor(private readonly automations: AutomationsService) {}

  @Get('bases/:id/automations')
  list(@Session() { user }: UserSession, @Id() baseId: string) {
    return this.automations.list(user.id, baseId);
  }

  @Post('automations')
  create(
    @Session() { user }: UserSession,
    @Body({ schema: createAutomationInput }) body: CreateAutomationInput,
  ) {
    return this.automations.create(user.id, body);
  }

  @Patch('automations/:id')
  update(
    @Session() { user }: UserSession,
    @Id() id: string,
    @Body({ schema: updateAutomationInput }) body: UpdateAutomationInput,
  ) {
    return this.automations.update(user.id, id, body);
  }

  @Delete('automations/:id')
  @HttpCode(204)
  remove(@Session() { user }: UserSession, @Id() id: string) {
    return this.automations.remove(user.id, id);
  }

  @Get('automations/:id/runs')
  listRuns(@Session() { user }: UserSession, @Id() id: string) {
    return this.automations.listRuns(user.id, id);
  }

  @Post('automations/:id/test')
  test(
    @Session() { user }: UserSession,
    @Id() id: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.limit(user.id, response);
    return this.automations.test(user.id, id);
  }

  @Post('automations/:id/runs/:runId/repeat')
  repeat(
    @Session() { user }: UserSession,
    @Id() id: string,
    @Param('runId', { schema: idParam }) runId: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    this.limit(user.id, response);
    return this.automations.repeat(user.id, id, runId);
  }

  private limit(userId: string, response: Response) {
    const { count, retryAfter } = this.limiter.hit(userId, MINUTE);
    if (count > SENT_BY_HAND_PER_MINUTE) {
      throw tooMany(response, retryAfter, 'Too many tests. Wait a minute.');
    }
  }
}
