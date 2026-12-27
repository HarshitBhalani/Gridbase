import { z } from 'zod';
import { idParam } from './common.js';

/** What is deleted can be brought back for this long. */
export const TRASH_DAYS = 30;
/** The trash shows this many records of each table, those deleted last first. */
export const TRASH_RECORDS_PER_TABLE = 50;

interface Trashed {
  id: string;
  name: string;
  deletedAt: string;
  /** Who deleted it. Null when it is not known any more. */
  deletedBy: string | null;
}
export type TrashedBase = Trashed & { workspace: string };
export type TrashedTable = Trashed;
export type TrashedField = Trashed & { tableId: string; table: string };
export type TrashedRecord = Trashed & { tableId: string; table: string };

export interface BaseTrash {
  tables: TrashedTable[];
  fields: TrashedField[];
  records: TrashedRecord[];
}

/** One thing in the trash. Records also need the table they are in. */
export const trashItemInput = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.enum(['base', 'table', 'field']), id: idParam }),
  z.strictObject({ kind: z.literal('record'), id: idParam, tableId: idParam }),
]);
export type TrashItemInput = z.infer<typeof trashItemInput>;
