import { answerInput, type AnswerInput } from '@gridbase/shared';
import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Injectable,
  Post,
  UseGuards,
  UseInterceptors,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { AllowAnonymous } from '@thallesp/nestjs-better-auth';
import type { Request, Response } from 'express';
import { tooMany } from '../common/limits.js';
import { RateLimiter } from '../common/rate-limiter.js';
import { LinkConcurrency, Token, VisitorGuard } from '../common/visitors.js';
import { FormsService } from './forms.service.js';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

/** Keeps a program from filling a table: neither quickly nor over a day. */
@Injectable()
export class AnswerGuard implements CanActivate {
  private readonly limiter = new RateLimiter();

  canActivate(context: ExecutionContext): boolean {
    const { ip, params } = context.switchToHttp().getRequest<Request>();
    const form = String(params.token);
    const limits = [
      { key: `minute ${ip}`, window: MINUTE, max: 10, message: 'Wait a minute and try again.' },
      { key: `day ${ip} ${form}`, window: DAY, max: 100, message: 'Try again tomorrow.' },
      { key: `form ${form}`, window: DAY, max: 2000, message: 'Try again tomorrow.' },
    ];
    // In this order, so what one visitor sends too much does not count for the others.
    for (const { key, window, max, message } of limits) {
      const { count, retryAfter } = this.limiter.hit(key, window);
      if (count <= max) continue;
      const response = context.switchToHttp().getResponse<Response>();
      throw tooMany(response, retryAfter, `Too many answers were sent. ${message}`);
    }
    return true;
  }
}

/** Forms for anyone who has the link. Nothing that is in the table can be read here. */
@AllowAnonymous()
@UseGuards(VisitorGuard)
@UseInterceptors(LinkConcurrency)
@Controller('open-forms/:token')
export class OpenFormsController {
  constructor(private readonly forms: FormsService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  open(@Token() token: string) {
    return this.forms.open(token);
  }

  @Post()
  @HttpCode(204)
  @UseGuards(AnswerGuard)
  answer(@Token() token: string, @Body({ schema: answerInput }) body: AnswerInput) {
    return this.forms.answer(token, body);
  }
}
