import type {
  BaseDetail,
  BaseSummary,
  BaseUseInput,
  HomeBase,
  WorkspaceDetail,
  WorkspaceSummary,
} from '@gridbase/shared';
import { Injectable, NotFoundException } from '@nestjs/common';
import { newId } from '../common/id.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { DataTables } from '../tables/data-tables.js';
import { basesOf, requireBase, requireOwner, roleIn, roleOf } from './roles.js';

const summary = { id: true, name: true } as const;
const oldestFirst = [{ createdAt: 'asc' }, { id: 'asc' }] as const;
const detailFor = (userId: string) =>
  ({
    ...summary,
    workspaceId: true,
    workspace: roleIn(userId),
    tables: { where: { deletedAt: null }, select: summary, orderBy: [...oldestFirst] },
  }) satisfies Prisma.BaseSelect;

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
    const bases = { where: { deletedAt: null }, select: summary, orderBy: [...oldestFirst] };
    const membership = await this.prisma.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId, userId } },
      select: { role: true, workspace: { select: { ...summary, bases } } },
    });
    if (!membership) throw new NotFoundException('Workspace not found');
    return { ...membership.workspace, role: membership.role };
  }

  async rename(userId: string, workspaceId: string, name: string): Promise<WorkspaceSummary> {
    const role = await requireOwner(this.prisma, userId, workspaceId);
    const workspace = await this.prisma.workspace.update({
      where: { id: workspaceId },
      data: { name },
      select: summary,
    });
    return { ...workspace, role };
  }

  /** For good, together with what is in the trash. */
  async remove(userId: string, workspaceId: string): Promise<void> {
    await requireOwner(this.prisma, userId, workspaceId);
    await this.dataTables.transaction(async (tx) => {
      // Locks in this order make a table that is being created right now wait, or be included.
      await tx.$queryRaw`SELECT id FROM workspace WHERE id = ${workspaceId} FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM base WHERE "workspaceId" = ${workspaceId} FOR UPDATE`;
      await this.dataTables.dropAll(tx, { base: { workspaceId } });
      await tx.workspace.deleteMany({ where: { id: workspaceId } });
    });
  }

  async createBase(userId: string, workspaceId: string, name: string): Promise<BaseSummary> {
    await roleOf(this.prisma, userId, workspaceId, 'build');
    return this.prisma.base.create({
      data: { id: newId('base'), workspaceId, name },
      select: summary,
    });
  }

  /** The bases of all workspaces, those opened last first. */
  async listBases(userId: string): Promise<HomeBase[]> {
    const bases = await this.prisma.base.findMany({
      where: basesOf(userId),
      select: {
        ...detailFor(userId),
        uses: { where: { userId }, select: { openedAt: true, starred: true } },
      },
      orderBy: [...oldestFirst],
    });
    return bases
      .map(({ uses: [use], ...base }) => ({
        ...toDetail(base),
        openedAt: use?.openedAt?.toISOString() ?? null,
        starred: use?.starred ?? false,
      }))
      .sort((a, b) => (b.openedAt ?? '').localeCompare(a.openedAt ?? ''));
  }

  async useBase(userId: string, baseId: string, { opened, starred }: BaseUseInput) {
    await requireBase(this.prisma, userId, baseId);
    const use = { openedAt: opened && new Date(), starred };
    await this.prisma.baseUse.upsert({
      where: { userId_baseId: { userId, baseId } },
      create: { userId, baseId, ...use },
      update: use,
    });
  }

  async getBase(userId: string, baseId: string): Promise<BaseDetail> {
    const base = await this.prisma.base.findFirst({
      where: { id: baseId, ...basesOf(userId) },
      select: detailFor(userId),
    });
    if (!base) throw new NotFoundException('Base not found');
    return toDetail(base);
  }

  async renameBase(userId: string, baseId: string, name: string): Promise<BaseSummary> {
    await requireBase(this.prisma, userId, baseId, 'build');
    return this.prisma.base.update({ where: { id: baseId }, data: { name }, select: summary });
  }

  /** Moves a base to the trash. Everything in it stays as it is until it is removed for good. */
  async removeBase(userId: string, baseId: string): Promise<void> {
    await requireBase(this.prisma, userId, baseId, 'build');
    await this.prisma.base.updateMany({
      where: { id: baseId, deletedAt: null },
      data: { deletedAt: new Date(), deletedBy: userId },
    });
  }
}

type FoundBase = Prisma.BaseGetPayload<{ select: ReturnType<typeof detailFor> }>;

/** Only people who are in the workspace find a base, so there is always a role. */
const toDetail = ({ workspace, ...base }: FoundBase): BaseDetail => ({
  ...base,
  role: workspace.members[0]!.role,
});
