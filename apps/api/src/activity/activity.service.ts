import {
  MAX_SHOWN_ACTIVITY,
  type ChangeAction,
  type ChangedCell,
  type RecordActivity,
  type RecordChange,
  type RecordComment,
} from '@gridbase/shared';
import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { sql } from 'kysely';
import { newId } from '../common/id.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { DATA_SCHEMA, DataTables } from '../tables/data-tables.js';
import { TablesService } from '../tables/tables.service.js';
import { requireRight, roleIn, tablesOf } from '../workspaces/roles.js';

const written = {
  id: true,
  text: true,
  createdAt: true,
  editedAt: true,
  userId: true,
  user: { select: { name: true } },
} satisfies Prisma.CommentSelect;
type Written = Prisma.CommentGetPayload<{ select: typeof written }>;

/** What people write about a record, and what was done to it. */
@Injectable()
export class ActivityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tables: TablesService,
    private readonly dataTables: DataTables,
  ) {}

  async get(userId: string, tableId: string, recordId: string): Promise<RecordActivity> {
    const { fields } = await this.tables.get({ userId }, tableId);
    const created = await this.findRecord(tableId, recordId);
    const fieldIds = fields.map(({ id }) => id);
    const [comments, changes] = await Promise.all([
      this.prisma.comment.findMany({
        where: { tableId, recordId },
        select: written,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: MAX_SHOWN_ACTIVITY,
      }),
      this.changesOf(tableId, recordId, fieldIds),
    ]);
    return {
      comments: comments.map((comment) => toComment(comment, userId)),
      changes: [...changes, created],
    };
  }

  async addComment(
    userId: string,
    tableId: string,
    recordId: string,
    text: string,
  ): Promise<RecordComment> {
    await this.tables.find({ userId }, tableId, 'comment');
    await this.findRecord(tableId, recordId);
    const comment = await this.prisma.comment.create({
      data: { id: newId('cmt'), tableId, recordId, userId, text },
      select: written,
    });
    return toComment(comment, userId);
  }

  async changeComment(userId: string, id: string, text: string): Promise<RecordComment> {
    const { mine } = await this.findComment(userId, id);
    if (!mine) throw new ForbiddenException('You can only change your own comments');
    const comment = await this.prisma.comment.update({
      where: { id },
      data: { text, editedAt: new Date() },
      select: written,
    });
    return toComment(comment, userId);
  }

  /** Owners can also delete what others wrote. */
  async removeComment(userId: string, id: string): Promise<void> {
    const { mine, role } = await this.findComment(userId, id);
    if (!mine) requireRight(role, 'manage');
    await this.prisma.comment.deleteMany({ where: { id } });
  }

  /** For changing or deleting it, so the person has to be allowed to write. */
  private async findComment(userId: string, id: string) {
    const comment = await this.prisma.comment.findFirst({
      where: { id, table: tablesOf(userId) },
      select: {
        userId: true,
        tableId: true,
        recordId: true,
        table: { select: { base: { select: { workspace: roleIn(userId) } } } },
      },
    });
    if (!comment) throw new NotFoundException('Comment not found');
    const role = comment.table.base.workspace.members[0]?.role;
    requireRight(role, 'comment');
    await this.findRecord(comment.tableId, comment.recordId);
    return { mine: comment.userId === userId, role };
  }

  /**
   * Who added a record, and when. Records keep this themselves, so it is known for longer than what
   * was changed later. Fails for records in the trash, whose comments come back together with them.
   */
  private async findRecord(tableId: string, id: string): Promise<RecordChange> {
    const { rows } = await sql<{ by: string | null; at: Date }>`
      select (select name from data.actor where actor.id = created_by) as by, created_at as at
      from ${sql.id(DATA_SCHEMA, tableId)}
      where id = ${id} and deleted_at is null`.execute(this.dataTables.db);
    const [record] = rows;
    if (!record) throw new NotFoundException(`Record not found: ${id}`);
    return { id, action: 'created', by: record.by, at: record.at.toISOString(), cells: [] };
  }

  /** What was done to a record after it was added, except to fields that are gone. */
  private async changesOf(
    tableId: string,
    recordId: string,
    fieldIds: string[],
  ): Promise<RecordChange[]> {
    const { rows } = await sql<{
      id: string;
      action: ChangeAction;
      by: string | null;
      at: Date;
      cells: ChangedCell[];
    }>`
      select change.id, action, actor.name as by, "createdAt" as at, cells
      from public.record_change change left join data.actor on actor.id = change.by
      where "tableId" = ${tableId} and "recordId" = ${recordId} and (
        action <> 'changed' or exists (
          select from jsonb_array_elements(cells) cell
          where cell->>'fieldId' = any(${fieldIds}::text[])
        )
      )
      order by change.id desc limit ${MAX_SHOWN_ACTIVITY}`.execute(this.dataTables.db);
    return rows.map(({ at, cells, ...change }) => ({
      ...change,
      at: at.toISOString(),
      cells: cells.filter(({ fieldId }) => fieldIds.includes(fieldId)),
    }));
  }
}

const toComment = (
  { userId: writerId, user, createdAt, editedAt, ...comment }: Written,
  userId: string,
): RecordComment => ({
  ...comment,
  by: user.name,
  createdAt: createdAt.toISOString(),
  editedAt: editedAt?.toISOString() ?? null,
  mine: writerId === userId,
});
