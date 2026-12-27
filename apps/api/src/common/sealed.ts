import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;
const TAG_BYTES = 16;

/** Every purpose has a key of its own, so nothing that was sealed for one can be used for another. */
const secretFor = (serverSecret: string, purpose: string) =>
  createHmac('sha256', serverSecret).update(purpose).digest();

/**
 * Makes a text unreadable for everyone who does not have the secret of the server. It can only be
 * opened for the same purpose and owner again.
 */
export function seal(serverSecret: string, purpose: string, owner: string, text: string): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, secretFor(serverSecret, purpose), iv);
  cipher.setAAD(Buffer.from(owner));
  const sealed = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, sealed, cipher.getAuthTag()]).toString('base64url');
}

/** Null when it was sealed for something else, was changed, or the server got a new secret. */
export function unseal(
  serverSecret: string,
  purpose: string,
  owner: string,
  sealed: string,
): string | null {
  const bytes = Buffer.from(sealed, 'base64url');
  try {
    const decipher = createDecipheriv(
      ALGORITHM,
      secretFor(serverSecret, purpose),
      bytes.subarray(0, IV_BYTES),
      { authTagLength: TAG_BYTES },
    );
    decipher.setAAD(Buffer.from(owner));
    decipher.setAuthTag(bytes.subarray(-TAG_BYTES));
    const text = decipher.update(bytes.subarray(IV_BYTES, -TAG_BYTES));
    return Buffer.concat([text, decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}
