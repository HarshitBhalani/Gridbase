import { idParam, trashItemInput, type TrashItemInput } from '@gridbase/shared';
import { Body, Controller, Get, HttpCode, Param, Post, UseInterceptors } from '@nestjs/common';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import { RecordQueue } from '../common/limits.js';
import { TrashService } from './trash.service.js';

@UseInterceptors(RecordQueue)
@Controller()
export class TrashController {
  constructor(private readonly trash: TrashService) {}

  @Get('trash')
  listBases(@Session() { user }: UserSession) {
    return this.trash.listBases(user.id);
  }

  @Get('bases/:id/trash')
  list(@Session() { user }: UserSession, @Param('id', { schema: idParam }) id: string) {
    return this.trash.list(user.id, id);
  }

  @Post('trash/restore')
  @HttpCode(204)
  restore(
    @Session() { user }: UserSession,
    @Body({ schema: trashItemInput }) item: TrashItemInput,
  ) {
    return this.trash.restore(user.id, item);
  }

  // POST, because some proxies drop the body of a DELETE request.
  @Post('trash/delete')
  @HttpCode(204)
  remove(@Session() { user }: UserSession, @Body({ schema: trashItemInput }) item: TrashItemInput) {
    return this.trash.remove(user.id, item);
  }
}
