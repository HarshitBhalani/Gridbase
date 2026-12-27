import { z } from 'zod';

export const NAME_MAX_LENGTH = 100;

export const nameText = z
  .string()
  .trim()
  .min(1, 'Enter a name')
  .max(NAME_MAX_LENGTH)
  .regex(/^\P{Cc}*$/u, 'Remove line breaks and control characters');

/** Body for creating or renaming a workspace, base or table. */
export const nameInput = z.strictObject({ name: nameText });
export type NameInput = z.infer<typeof nameInput>;

export const idParam = z.string().regex(/^[a-z]+_[0-9a-z]{16}$/, 'Invalid ID');
/** People have IDs that were made by Better Auth, which look different. */
export const personId = z.string().regex(/^[\w-]{1,100}$/, 'Invalid ID');
