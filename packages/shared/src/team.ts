import { z } from 'zod';

/** From the most rights to the fewest. Each role has the rights of all that follow it. */
export const WORKSPACE_ROLES = ['OWNER', 'CREATOR', 'EDITOR', 'COMMENTER', 'VIEWER'] as const;
export type WorkspaceRole = (typeof WORKSPACE_ROLES)[number];

/**
 * manage: members, the AI key, API keys, and the workspace itself.
 * build: bases, tables, fields, forms, interfaces and automations.
 * edit: records, files and saved views.
 * comment: write comments. Everyone in a workspace can read.
 */
const RIGHTS = {
  manage: 'OWNER',
  build: 'CREATOR',
  edit: 'EDITOR',
  comment: 'COMMENTER',
  read: 'VIEWER',
} as const;
export type Right = keyof typeof RIGHTS;

/** Whether people with this role may do something. */
export const can = (role: WorkspaceRole | undefined, right: Right) =>
  role !== undefined && WORKSPACE_ROLES.indexOf(role) <= WORKSPACE_ROLES.indexOf(RIGHTS[right]);

export const MAX_MEMBERS = 100;
export const roleInput = z.strictObject({ role: z.enum(WORKSPACE_ROLES) });
export type RoleInput = z.infer<typeof roleInput>;
/** Whoever joins with a link never becomes an owner right away. */
export const INVITE_ROLES = ['CREATOR', 'EDITOR', 'COMMENTER', 'VIEWER'] as const;
export const inviteInput = z.strictObject({ role: z.enum(INVITE_ROLES) });
export type InviteInput = z.infer<typeof inviteInput>;

export interface WorkspaceMember {
  id: string;
  name: string;
  /** Null for those who may not know it. */
  email: string | null;
  role: WorkspaceRole;
}

export interface WorkspaceTeam {
  members: WorkspaceMember[];
  /** The link to join, and what whoever joins with it may do. Only owners get to see it. */
  invite: { token: string; expiresAt: string; role: WorkspaceRole } | null;
}

/** What someone sees who opens the link to join. */
export interface InviteSummary {
  workspace: string;
  role: WorkspaceRole;
  /** Whether they are in the workspace already. */
  joined: boolean;
}
