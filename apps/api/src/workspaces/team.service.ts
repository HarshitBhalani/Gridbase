import {
  MAX_MEMBERS,
  type InviteSummary,
  type WorkspaceRole,
  type WorkspaceTeam,
} from '@gridbase/shared';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { newToken } from '../common/visitors.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';

const INVITE_DAYS = 7;

/** Who belongs to a workspace, and how others join it. */
@Injectable()
export class TeamService {
  constructor(private readonly prisma: PrismaService) {}

  async get(userId: string, workspaceId: string): Promise<WorkspaceTeam> {
    const role = await roleOf(this.prisma, userId, workspaceId);
    const [members, invite] = await Promise.all([
      this.prisma.workspaceMember.findMany({
        where: { workspaceId },
        select: { role: true, user: { select: { id: true, name: true, email: true } } },
        orderBy: [{ createdAt: 'asc' }, { userId: 'asc' }],
      }),
      this.prisma.invite.findFirst({ where: { workspaceId, expiresAt: { gt: new Date() } } }),
    ]);
    return {
      members: members.map(({ user, ...member }) => ({ ...user, ...member })),
      invite:
        role === 'OWNER' && invite
          ? { token: invite.token, expiresAt: invite.expiresAt.toISOString() }
          : null,
    };
  }

  /** A new link replaces the one before, which then stops working. */
  async invite(userId: string, workspaceId: string): Promise<WorkspaceTeam> {
    await requireOwner(this.prisma, userId, workspaceId);
    const expiresAt = new Date(Date.now() + INVITE_DAYS * 24 * 60 * 60 * 1000);
    const link = { token: newToken(), expiresAt };
    await this.prisma.invite.upsert({
      where: { workspaceId },
      create: { workspaceId, ...link },
      update: link,
    });
    return this.get(userId, workspaceId);
  }

  async endInvite(userId: string, workspaceId: string): Promise<void> {
    await requireOwner(this.prisma, userId, workspaceId);
    await this.prisma.invite.deleteMany({ where: { workspaceId } });
  }

  async findInvite(userId: string, token: string): Promise<InviteSummary> {
    const { workspaceId, workspace } = await findInvite(this.prisma, token);
    const joined = await this.prisma.workspaceMember.count({ where: { workspaceId, userId } });
    return { workspace: workspace.name, joined: joined > 0 };
  }

  async join(userId: string, token: string): Promise<{ workspaceId: string }> {
    return this.prisma.$transaction(async (tx) => {
      const { workspaceId } = await findInvite(tx, token);
      await lock(tx, workspaceId);
      // Looked up again: the link may have ended while this waited.
      await findInvite(tx, token);
      const others = await tx.workspaceMember.findMany({
        where: { workspaceId },
        select: { userId: true },
      });
      if (others.some((other) => other.userId === userId)) return { workspaceId };
      if (others.length >= MAX_MEMBERS) {
        throw new BadRequestException(`A workspace can have up to ${MAX_MEMBERS} members`);
      }
      await tx.workspaceMember.create({ data: { workspaceId, userId, role: 'MEMBER' } });
      return { workspaceId };
    });
  }

  async setRole(userId: string, workspaceId: string, memberId: string, role: WorkspaceRole) {
    await this.prisma.$transaction(async (tx) => {
      await requireOwner(tx, userId, workspaceId);
      await lock(tx, workspaceId);
      if (role !== 'OWNER') await requireOtherOwner(tx, workspaceId, memberId);
      const { count } = await tx.workspaceMember.updateMany({
        where: { workspaceId, userId: memberId },
        data: { role },
      });
      if (count === 0) throw new NotFoundException('Member not found');
    });
  }

  /** Owners can remove anyone. Everyone can leave, unless nobody could manage it afterwards. */
  async remove(userId: string, workspaceId: string, memberId: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      if (memberId === userId) await roleOf(tx, userId, workspaceId);
      else await requireOwner(tx, userId, workspaceId);
      await lock(tx, workspaceId);
      await requireOtherOwner(tx, workspaceId, memberId);
      await tx.workspaceMember.deleteMany({ where: { workspaceId, userId: memberId } });
      await tx.baseUse.deleteMany({ where: { userId: memberId, base: { workspaceId } } });
    });
  }
}

type Db = PrismaService | Prisma.TransactionClient;

async function roleOf(db: Db, userId: string, workspaceId: string): Promise<WorkspaceRole> {
  const member = await db.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId, userId } },
    select: { role: true },
  });
  if (!member) throw new NotFoundException('Workspace not found');
  return member.role;
}

async function requireOwner(db: Db, userId: string, workspaceId: string) {
  if ((await roleOf(db, userId, workspaceId)) === 'OWNER') return;
  throw new ForbiddenException('Only the workspace owner can do this');
}

/** Two owners who leave at the same moment must not both succeed. */
const lock = (tx: Prisma.TransactionClient, workspaceId: string) =>
  tx.$queryRaw`SELECT id FROM workspace WHERE id = ${workspaceId} FOR UPDATE`;

async function requireOtherOwner(tx: Prisma.TransactionClient, workspaceId: string, id: string) {
  const owners = await tx.workspaceMember.count({
    where: { workspaceId, role: 'OWNER', userId: { not: id } },
  });
  if (owners === 0) throw new BadRequestException('A workspace needs at least one owner');
}

async function findInvite(db: Db, token: string) {
  const invite = await db.invite.findFirst({
    where: { token, expiresAt: { gt: new Date() } },
    select: { workspaceId: true, workspace: { select: { name: true } } },
  });
  if (!invite)
    throw new NotFoundException('This invitation is no longer valid. Ask for a new one.');
  return invite;
}
