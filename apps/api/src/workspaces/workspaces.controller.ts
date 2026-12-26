import { nameInput, type NameInput } from '@gridbase/shared';
import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import { WorkspacesService } from './workspaces.service.js';

@Controller()
export class WorkspacesController {
  constructor(private readonly workspaces: WorkspacesService) {}

  @Get('workspaces')
  list(@Session() { user }: UserSession) {
    return this.workspaces.list(user.id);
  }

  @Post('workspaces')
  create(@Session() { user }: UserSession, @Body({ schema: nameInput }) body: NameInput) {
    return this.workspaces.create(user.id, body.name);
  }

  @Get('workspaces/:id')
  get(@Session() { user }: UserSession, @Param('id') id: string) {
    return this.workspaces.get(user.id, id);
  }

  @Patch('workspaces/:id')
  rename(
    @Session() { user }: UserSession,
    @Param('id') id: string,
    @Body({ schema: nameInput }) body: NameInput,
  ) {
    return this.workspaces.rename(user.id, id, body.name);
  }

  @Delete('workspaces/:id')
  @HttpCode(204)
  remove(@Session() { user }: UserSession, @Param('id') id: string) {
    return this.workspaces.remove(user.id, id);
  }

  @Post('workspaces/:id/bases')
  createBase(
    @Session() { user }: UserSession,
    @Param('id') id: string,
    @Body({ schema: nameInput }) body: NameInput,
  ) {
    return this.workspaces.createBase(user.id, id, body.name);
  }

  @Get('bases/:id')
  getBase(@Session() { user }: UserSession, @Param('id') id: string) {
    return this.workspaces.getBase(user.id, id);
  }

  @Patch('bases/:id')
  renameBase(
    @Session() { user }: UserSession,
    @Param('id') id: string,
    @Body({ schema: nameInput }) body: NameInput,
  ) {
    return this.workspaces.renameBase(user.id, id, body.name);
  }

  @Delete('bases/:id')
  @HttpCode(204)
  removeBase(@Session() { user }: UserSession, @Param('id') id: string) {
    return this.workspaces.removeBase(user.id, id);
  }

  @Post('bases/:id/tables')
  createTable(
    @Session() { user }: UserSession,
    @Param('id') id: string,
    @Body({ schema: nameInput }) body: NameInput,
  ) {
    return this.workspaces.createTable(user.id, id, body.name);
  }

  @Patch('tables/:id')
  renameTable(
    @Session() { user }: UserSession,
    @Param('id') id: string,
    @Body({ schema: nameInput }) body: NameInput,
  ) {
    return this.workspaces.renameTable(user.id, id, body.name);
  }

  @Delete('tables/:id')
  @HttpCode(204)
  removeTable(@Session() { user }: UserSession, @Param('id') id: string) {
    return this.workspaces.removeTable(user.id, id);
  }
}
