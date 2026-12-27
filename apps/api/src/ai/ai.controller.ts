import {
  connectAiInput,
  fillInput,
  idParam,
  planInput,
  type ConnectAiInput,
  type FillInput,
  type PlanInput,
} from '@gridbase/shared';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  Res,
  UseInterceptors,
} from '@nestjs/common';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import type { Response } from 'express';
import { tooMany, UserConcurrency } from '../common/limits.js';
import { RateLimiter } from '../common/rate-limiter.js';
import { AiService } from './ai.service.js';

const Id = () => Param('id', { schema: idParam });
const Answer = () => Res({ passthrough: true });
const MINUTE = 60_000;
/** Keeps others from using this server to find out whether stolen keys work. */
const KEYS_PER_MINUTE = 10;

@Controller()
export class AiController {
  private readonly limiter = new RateLimiter();

  constructor(private readonly ai: AiService) {}

  @Get('workspaces/:id/ai')
  get(@Session() { user }: UserSession, @Id() id: string) {
    return this.ai.get(user.id, id);
  }

  @Put('workspaces/:id/ai')
  connect(
    @Session() { user }: UserSession,
    @Id() id: string,
    @Body({ schema: connectAiInput }) input: ConnectAiInput,
    @Answer() response: Response,
  ) {
    const { count, retryAfter } = this.limiter.hit(user.id, MINUTE);
    if (count > KEYS_PER_MINUTE) {
      throw tooMany(response, retryAfter, 'Too many keys. Wait a minute and try again.');
    }
    return this.ai.connect(user.id, id, input);
  }

  @Delete('workspaces/:id/ai')
  @HttpCode(204)
  disconnect(@Session() { user }: UserSession, @Id() id: string) {
    return this.ai.disconnect(user.id, id);
  }

  @Post('workspaces/:id/ai/plan')
  @HttpCode(200)
  @UseInterceptors(UserConcurrency)
  plan(
    @Session() { user }: UserSession,
    @Id() id: string,
    @Body({ schema: planInput }) { description }: PlanInput,
    @Answer() response: Response,
  ) {
    return this.ai.plan(user.id, id, description, untilClosed(response));
  }

  @Post('tables/:id/fill')
  @HttpCode(200)
  @UseInterceptors(UserConcurrency)
  fill(
    @Session() { user }: UserSession,
    @Id() id: string,
    @Body({ schema: fillInput }) input: FillInput,
    @Answer() response: Response,
  ) {
    return this.ai.fill(user.id, id, input, untilClosed(response));
  }
}

/** Ends when the browser does not wait for the answer anymore. */
function untilClosed(response: Response): AbortSignal {
  const controller = new AbortController();
  response.on('close', () => controller.abort());
  return controller.signal;
}
