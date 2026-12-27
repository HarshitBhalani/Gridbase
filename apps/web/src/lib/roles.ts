import type { WorkspaceRole } from '@gridbase/shared';

/** The name of each role, and what people with it can do. */
export const roles: Record<WorkspaceRole, { name: string; can: string }> = {
  OWNER: {
    name: 'Owner',
    can: 'do everything, also with the team, the API keys and the workspace itself',
  },
  CREATOR: {
    name: 'Creator',
    can: 'build bases with their tables, forms, interfaces and automations',
  },
  EDITOR: {
    name: 'Editor',
    can: 'change records, files and saved views, but not how tables are built',
  },
  COMMENTER: { name: 'Commenter', can: 'look at everything and write comments' },
  VIEWER: { name: 'Viewer', can: 'look at everything, but change nothing' },
};
