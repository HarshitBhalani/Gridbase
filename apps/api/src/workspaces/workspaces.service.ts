import type {
  BaseDetail,
  BaseSummary,
  TableSummary,
  WorkspaceDetail,
  WorkspaceSummary,
} from '@gridbase/shared';
import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { newId } from '../common/id.js';
import { PrismaService } from '../database/prisma.service.js';

const summary = { id: true, name: true } as const;
const oldestFirst = [{ createdAt: 'asc' }, { id: 'asc' }] as const;

/**
 * Every method takes the signed-in user's ID and only touches workspaces they belong to.
 * Anything else is reported as "not found", so IDs of other people's data are not confirmed.
 */
@Injectable()
export class WorkspacesService {
  constructor(private readonly prisma: PrismaService) {}

  async list(userId: string): Promise<WorkspaceSummary[]> {
    const memberships = await this.prisma.workspaceMember.findMany({
      where: { userId },
      select: { role: true, workspace: { select: summary } },
      orderBy: { workspace: { createdAt: 'asc' } },
    });
    return memberships.map(({ role, workspace }) => ({ ...workspace, role }));
  }

  async create(userId: string, name: string): Promise<WorkspaceSummary> {
    const workspace = await this.prisma.workspace.create({
      data: { id: newId('wsp'), name, members: { create: { userId, role: 'OWNER' } } },
      select: summary,
    });
    return { ...workspace, role: 'OWNER' };
  }

  async get(userId: string, workspaceId: string): Promise<WorkspaceDetail> {
    const { role, workspace } = await this.membership(userId, workspaceId);
    return { ...workspace, role };
  }

  async rename(userId: string, workspaceId: string, name: string): Promise<WorkspaceSummary> {
    await this.requireOwner(userId, workspaceId);
    const workspace = await this.prisma.workspace.update({
      where: { id: workspaceId },
      data: { name },
      select: summary,
    });
    return { ...workspace, role: 'OWNER' };
  }

  async remove(userId: string, workspaceId: string): Promise<void> {
    await this.requireOwner(userId, workspaceId);
    await this.prisma.workspace.delete({ where: { id: workspaceId } });
  }

  async createBase(userId: string, workspaceId: string, name: string): Promise<BaseSummary> {
    await this.membership(userId, workspaceId);
    return this.prisma.base.create({
      data: { id: newId('base'), workspaceId, name },
      select: summary,
    });
  }

  async getBase(userId: string, baseId: string): Promise<BaseDetail> {
    const base = await this.prisma.base.findFirst({
      where: { id: baseId, workspace: { members: { some: { userId } } } },
      select: {
        ...summary,
        workspaceId: true,
        tables: { select: summary, orderBy: [...oldestFirst] },
      },
    });
    if (!base) throw new NotFoundException('Base not found');
    return base;
  }

  async renameBase(userId: string, baseId: string, name: string): Promise<BaseSummary> {
    await this.getBase(userId, baseId);
    return this.prisma.base.update({ where: { id: baseId }, data: { name }, select: summary });
  }

  async removeBase(userId: string, baseId: string): Promise<void> {
    await this.getBase(userId, baseId);
    await this.prisma.base.delete({ where: { id: baseId } });
  }

  async createTable(userId: string, baseId: string, name: string): Promise<TableSummary> {
    await this.getBase(userId, baseId);
    return this.prisma.table.create({
      data: { id: newId('tbl'), baseId, name },
      select: summary,
    });
  }

  async renameTable(userId: string, tableId: string, name: string): Promise<TableSummary> {
    await this.requireTable(userId, tableId);
    return this.prisma.table.update({ where: { id: tableId }, data: { name }, select: summary });
  }

  async removeTable(userId: string, tableId: string): Promise<void> {
    await this.requireTable(userId, tableId);
    await this.prisma.table.delete({ where: { id: tableId } });
  }

  private async membership(userId: string, workspaceId: string) {
    const membership = await this.prisma.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId, userId } },
      select: {
        role: true,
        workspace: {
          select: { ...summary, bases: { select: summary, orderBy: [...oldestFirst] } },
        },
      },
    });
    if (!membership) throw new NotFoundException('Workspace not found');
    return membership;
  }

  private async requireOwner(userId: string, workspaceId: string) {
    const { role } = await this.membership(userId, workspaceId);
    if (role !== 'OWNER') throw new ForbiddenException('Only the workspace owner can do this');
  }

  private async requireTable(userId: string, tableId: string) {
    const table = await this.prisma.table.findFirst({
      where: { id: tableId, base: { workspace: { members: { some: { userId } } } } },
      select: { id: true },
    });
    if (!table) throw new NotFoundException('Table not found');
  }
}
