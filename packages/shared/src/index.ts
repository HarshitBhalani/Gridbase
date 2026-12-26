import { z } from 'zod';

export const NAME_MAX_LENGTH = 100;
export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 128;

/** Body for creating or renaming a workspace, base or table. */
export const nameInput = z.strictObject({
  name: z.string().trim().min(1, 'Enter a name').max(NAME_MAX_LENGTH),
});
export type NameInput = z.infer<typeof nameInput>;

export type WorkspaceRole = 'OWNER' | 'MEMBER';

export interface TableSummary {
  id: string;
  name: string;
}

export interface BaseSummary {
  id: string;
  name: string;
}

export interface BaseDetail extends BaseSummary {
  workspaceId: string;
  tables: TableSummary[];
}

export interface WorkspaceSummary {
  id: string;
  name: string;
  role: WorkspaceRole;
}

export interface WorkspaceDetail extends WorkspaceSummary {
  bases: BaseSummary[];
}
