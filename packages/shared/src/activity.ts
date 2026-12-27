import { z } from 'zod';

export const MAX_COMMENT_LENGTH = 5000;
export const commentInput = z.strictObject({
  text: z
    .string()
    .trim()
    .min(1, 'Write something first')
    .max(MAX_COMMENT_LENGTH)
    .refine((text) => !text.includes('\0'), 'Contains a character that cannot be stored'),
});
export type CommentInput = z.infer<typeof commentInput>;

export interface RecordComment {
  id: string;
  text: string;
  /** The name of who wrote it. */
  by: string;
  createdAt: string;
  /** Null unless it was changed later. */
  editedAt: string | null;
  /** Whether it is from the person who asks, and so can be changed by them. */
  mine: boolean;
}

export const CHANGE_ACTIONS = ['created', 'changed', 'deleted', 'restored'] as const;
export type ChangeAction = (typeof CHANGE_ACTIONS)[number];

/** A cell before or after a change. Choices, people, files and records are given by name. */
export type ShownValue = string | number | boolean | null;
export interface ChangedCell {
  fieldId: string;
  before: ShownValue;
  after: ShownValue;
}

export interface RecordChange {
  id: string;
  action: ChangeAction;
  /** A person, an API key or a form. Null when it is not known any more. */
  by: string | null;
  at: string;
  /** Only for "changed". */
  cells: ChangedCell[];
}

/** The history of a record is kept for this long. Who added it is always known. */
export const HISTORY_DAYS = 90;
/** How many comments and changes of a record can be seen, besides that it was added. */
export const MAX_SHOWN_ACTIVITY = 100;
/** The newest ones first. */
export interface RecordActivity {
  comments: RecordComment[];
  changes: RecordChange[];
}
