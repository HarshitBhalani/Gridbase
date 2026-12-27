import {
  idParam,
  inviteInput,
  personId,
  roleInput,
  type InviteInput,
  type RoleInput,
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
  UseGuards,
} from '@nestjs/common';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import { Token, VisitorGuard } from '../common/visitors.js';
import { TeamService } from './team.service.js';

const Id = () => Param('id', { schema: idParam });
const MemberId = () => Param('memberId', { schema: personId });

@Controller()
export class TeamController {
  constructor(private readonly team: TeamService) {}

  @Get('workspaces/:id/team')
  get(@Session() { user }: UserSession, @Id() id: string) {
    return this.team.get(user.id, id);
  }

  @Put('workspaces/:id/invite')
  invite(
    @Session() { user }: UserSession,
    @Id() id: string,
    @Body({ schema: inviteInput }) input: InviteInput,
  ) {
    return this.team.invite(user.id, id, input);
  }

  @Delete('workspaces/:id/invite')
  @HttpCode(204)
  endInvite(@Session() { user }: UserSession, @Id() id: string) {
    return this.team.endInvite(user.id, id);
  }

  @Patch('workspaces/:id/members/:memberId')
  @HttpCode(204)
  setRole(
    @Session() { user }: UserSession,
    @Id() id: string,
    @MemberId() memberId: string,
    @Body({ schema: roleInput }) { role }: RoleInput,
  ) {
    return this.team.setRole(user.id, id, memberId, role);
  }

  @Delete('workspaces/:id/members/:memberId')
  @HttpCode(204)
  remove(@Session() { user }: UserSession, @Id() id: string, @MemberId() memberId: string) {
    return this.team.remove(user.id, id, memberId);
  }

  @Get('invites/:token')
  @UseGuards(VisitorGuard)
  findInvite(@Session() { user }: UserSession, @Token() token: string) {
    return this.team.findInvite(user.id, token);
  }

  @Post('invites/:token/join')
  @HttpCode(200)
  @UseGuards(VisitorGuard)
  join(@Session() { user }: UserSession, @Token() token: string) {
    return this.team.join(user.id, token);
  }
}
