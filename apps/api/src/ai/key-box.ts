import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;
const TAG_BYTES = 16;

const secretFor = (serverSecret: string) =>
  createHmac('sha256', serverSecret).update('keys for ai').digest();

/**
 * Makes a key unreadable for anyone who gets hold of the database but not of the server's secret.
 * It can only be opened for the same workspace again.
 */
export function sealKey(serverSecret: string, workspaceId: string, key: string): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, secretFor(serverSecret), iv);
  cipher.setAAD(Buffer.from(workspaceId));
  const sealed = Buffer.concat([cipher.update(key, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, sealed, cipher.getAuthTag()]).toString('base64');
}

/** Null when it was sealed for another workspace, or before the server got a new secret. */
export function openKey(serverSecret: string, workspaceId: string, sealed: string): string | null {
  const bytes = Buffer.from(sealed, 'base64');
  try {
    const decipher = createDecipheriv(
      ALGORITHM,
      secretFor(serverSecret),
      bytes.subarray(0, IV_BYTES),
      { authTagLength: TAG_BYTES },
    );
    decipher.setAAD(Buffer.from(workspaceId));
    decipher.setAuthTag(bytes.subarray(-TAG_BYTES));
    const key = decipher.update(bytes.subarray(IV_BYTES, -TAG_BYTES));
    return Buffer.concat([key, decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}
