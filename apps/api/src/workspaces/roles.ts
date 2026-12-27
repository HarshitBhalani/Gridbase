import { can, type Right, type WorkspaceRole } from '@gridbase/shared';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import type { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';

type Db = PrismaService | Prisma.TransactionClient;

/** The bases that a person can see. Those in the trash are gone for everything but the trash. */
export const basesOf = (userId: string) =>
  ({
    deletedAt: null,
    workspace: { members: { some: { userId } } },
  }) satisfies Prisma.BaseWhereInput;

/** The tables that a person can see. */
export const tablesOf = (userId: string) =>
  ({ deletedAt: null, base: basesOf(userId) }) satisfies Prisma.TableWhereInput;

/** For links that work without a login: tables that are not in the trash, nor is their base. */
export const inUse = {
  deletedAt: null,
  base: { deletedAt: null },
} satisfies Prisma.TableWhereInput;

/** Reads the role of a person together with something of their workspace. */
export const roleIn = (userId: string) =>
  ({ select: { members: { where: { userId }, select: { role: true } } } }) satisfies {
    select: Prisma.WorkspaceSelect;
  };

const refusals: Record<Right, string> = {
  manage: 'Only an owner of the workspace can do this',
  build: 'Only owners and creators can do this',
  edit: 'You can look at this, but not change it',
  comment: 'You can only read here',
  read: 'You cannot open this',
};

/** For people whose access was checked already: fails unless their role has the right. */
export function requireRight(role: WorkspaceRole | undefined, right: Right) {
  if (!can(role, right)) {
    throw new ForbiddenException(
      right === 'manage' ? refusals.manage : `${refusals[right]}. An owner can change your role.`,
    );
  }
}

/** Fails for people who are not in the workspace, or whose role lacks the right. */
export async function roleOf(
  db: Db,
  userId: string,
  workspaceId: string,
  right: Right = 'read',
): Promise<WorkspaceRole> {
  const member = await db.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId, userId } },
    select: { role: true },
  });
  if (!member) throw new NotFoundException('Workspace not found');
  requireRight(member.role, right);
  return member.role;
}

export const requireOwner = (db: Db, userId: string, workspaceId: string) =>
  roleOf(db, userId, workspaceId, 'manage');

/** Finds the workspace of a base. Fails like `roleOf`, and for bases in the trash. */
export async function requireBase(db: Db, userId: string, baseId: string, right: Right = 'read') {
  const base = await db.base.findFirst({
    where: { id: baseId, ...basesOf(userId) },
    select: { workspaceId: true },
  });
  if (!base) throw new NotFoundException('Base not found');
  const role = await roleOf(db, userId, base.workspaceId, right);
  return { ...base, role };
}
