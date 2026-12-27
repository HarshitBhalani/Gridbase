import { seal, unseal } from '../common/sealed.js';

const PURPOSE = 'keys for ai';

/** For the database, which then does not hold the key itself. */
export const sealKey = (serverSecret: string, workspaceId: string, key: string) =>
  seal(serverSecret, PURPOSE, workspaceId, key);

/** Null when it was sealed for another workspace, or before the server got a new secret. */
export const openKey = (serverSecret: string, workspaceId: string, sealed: string) =>
  unseal(serverSecret, PURPOSE, workspaceId, sealed);
