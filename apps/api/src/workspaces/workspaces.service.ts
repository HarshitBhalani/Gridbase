import type {
  BaseDetail,
  BaseSummary,
  BaseUseInput,
  HomeBase,
  WorkspaceDetail,
  WorkspaceSummary,
} from '@gridbase/shared';
import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { newId } from '../common/id.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { DataTables } from '../tables/data-tables.js';

const summary = { id: true, name: true } as const;
const oldestFirst = [{ createdAt: 'asc' }, { id: 'asc' }] as const;
const detail = {
  ...summary,
  workspaceId: true,
  tables: { select: summary, orderBy: [...oldestFirst] },
} satisfies Prisma.BaseSelect;

/**
 * Every method takes the signed-in user's ID and only touches workspaces they belong to.
 * Anything else is reported as "not found", so IDs of other people's data are not confirmed.
 */
@Injectable()
export class WorkspacesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly dataTables: DataTables,
  ) {}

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
    await this.dataTables.transaction(async (tx) => {
      // Locks in this order make a table that is being created right now wait, or be included.
      await tx.$queryRaw`SELECT id FROM workspace WHERE id = ${workspaceId} FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM base WHERE "workspaceId" = ${workspaceId} FOR UPDATE`;
      await this.dataTables.dropAll(tx, { base: { workspaceId } });
      await tx.workspace.deleteMany({ where: { id: workspaceId } });
    });
  }

  async createBase(userId: string, workspaceId: string, name: string): Promise<BaseSummary> {
    await this.membership(userId, workspaceId);
    return this.prisma.base.create({
      data: { id: newId('base'), workspaceId, name },
      select: summary,
    });
  }

  /** The bases of all workspaces, those opened last first. */
  async listBases(userId: string): Promise<HomeBase[]> {
    const bases = await this.prisma.base.findMany({
      where: { workspace: { members: { some: { userId } } } },
      select: {
        ...detail,
        uses: { where: { userId }, select: { openedAt: true, starred: true } },
      },
      orderBy: [...oldestFirst],
    });
    return bases
      .map(({ uses: [use], ...base }) => ({
        ...base,
        openedAt: use?.openedAt?.toISOString() ?? null,
        starred: use?.starred ?? false,
      }))
      .sort((a, b) => (b.openedAt ?? '').localeCompare(a.openedAt ?? ''));
  }

  async useBase(userId: string, baseId: string, { opened, starred }: BaseUseInput) {
    await this.getBase(userId, baseId);
    const use = { openedAt: opened && new Date(), starred };
    await this.prisma.baseUse.upsert({
      where: { userId_baseId: { userId, baseId } },
      create: { userId, baseId, ...use },
      update: use,
    });
  }

  async getBase(userId: string, baseId: string): Promise<BaseDetail> {
    const base = await this.prisma.base.findFirst({
      where: { id: baseId, workspace: { members: { some: { userId } } } },
      select: detail,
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
    await this.dataTables.transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM base WHERE id = ${baseId} FOR UPDATE`;
      await this.dataTables.dropAll(tx, { baseId });
      await tx.base.deleteMany({ where: { id: baseId } });
    });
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
}
