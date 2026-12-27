import type { WorkspaceRole } from '@gridbase/shared';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import type { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';

type Db = PrismaService | Prisma.TransactionClient;

/** Fails for people who are not in the workspace. */
export async function roleOf(db: Db, userId: string, workspaceId: string): Promise<WorkspaceRole> {
  const member = await db.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId, userId } },
    select: { role: true },
  });
  if (!member) throw new NotFoundException('Workspace not found');
  return member.role;
}

export async function requireOwner(db: Db, userId: string, workspaceId: string) {
  if ((await roleOf(db, userId, workspaceId)) === 'OWNER') return;
  throw new ForbiddenException('Only the workspace owner can do this');
}
