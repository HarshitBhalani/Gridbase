import { commentInput, idParam, type CommentInput } from '@gridbase/shared';
import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Res } from '@nestjs/common';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import type { Response } from 'express';
import { tooMany } from '../common/limits.js';
import { RateLimiter } from '../common/rate-limiter.js';
import { ActivityService } from './activity.service.js';

const Id = () => Param('id', { schema: idParam });
const RecordId = () => Param('recordId', { schema: idParam });
const MINUTE = 60_000;
const COMMENTS_PER_MINUTE = 20;

@Controller()
export class ActivityController {
  private readonly limiter = new RateLimiter();

  constructor(private readonly activity: ActivityService) {}

  @Get('tables/:id/records/:recordId/activity')
  get(@Session() { user }: UserSession, @Id() tableId: string, @RecordId() recordId: string) {
    return this.activity.get(user.id, tableId, recordId);
  }

  @Post('tables/:id/records/:recordId/comments')
  addComment(
    @Session() { user }: UserSession,
    @Id() tableId: string,
    @RecordId() recordId: string,
    @Body({ schema: commentInput }) { text }: CommentInput,
    @Res({ passthrough: true }) response: Response,
  ) {
    const { count, retryAfter } = this.limiter.hit(user.id, MINUTE);
    if (count > COMMENTS_PER_MINUTE) {
      throw tooMany(response, retryAfter, 'Too many comments. Wait a minute.');
    }
    return this.activity.addComment(user.id, tableId, recordId, text);
  }

  @Patch('comments/:id')
  changeComment(
    @Session() { user }: UserSession,
    @Id() id: string,
    @Body({ schema: commentInput }) { text }: CommentInput,
  ) {
    return this.activity.changeComment(user.id, id, text);
  }

  @Delete('comments/:id')
  @HttpCode(204)
  removeComment(@Session() { user }: UserSession, @Id() id: string) {
    return this.activity.removeComment(user.id, id);
  }
}
