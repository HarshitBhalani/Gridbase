import {
  MAX_VIEWS,
  type CreateViewInput,
  type RecordView,
  type SavedView,
  type UpdateViewInput,
  type ViewLayout,
} from '@gridbase/shared';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { newId } from '../common/id.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import type { ViewModel } from '../generated/prisma/models.js';
import { tablesOf } from '../workspaces/roles.js';
import { matching, sortKeys } from './record-query.js';
import { TablesService } from './tables.service.js';

const summary = { id: true, name: true, view: true, layout: true } as const;

@Injectable()
export class ViewsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tables: TablesService,
  ) {}

  /** For callers that have already checked access to the table. */
  async list(tableId: string): Promise<SavedView[]> {
    const views = await this.prisma.view.findMany({
      where: { tableId },
      select: summary,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return views.map(toSavedView);
  }

  async create(
    userId: string,
    tableId: string,
    { name, view, layout = {} }: CreateViewInput,
  ): Promise<SavedView> {
    await this.checkView(userId, tableId, view);
    if ((await this.prisma.view.count({ where: { tableId } })) >= MAX_VIEWS) {
      throw new BadRequestException(`A table can have up to ${MAX_VIEWS} views`);
    }
    const created = await this.prisma.view.create({
      data: { id: newId('view'), tableId, name, view: toJson(view), layout: toJson(layout) },
      select: summary,
    });
    return toSavedView(created);
  }

  async update(
    userId: string,
    viewId: string,
    { name, view, layout }: UpdateViewInput,
  ): Promise<SavedView> {
    await this.checkView(userId, await this.tableOf(userId, viewId), view);
    const updated = await this.prisma.view.update({
      where: { id: viewId },
      data: { name, view: view && toJson(view), layout: layout && toJson(layout) },
      select: summary,
    });
    return toSavedView(updated);
  }

  async remove(userId: string, viewId: string): Promise<void> {
    await this.tables.find({ userId }, await this.tableOf(userId, viewId), 'edit');
    await this.prisma.view.deleteMany({ where: { id: viewId } });
  }

  /** Throws unless the person can change views, and the view fits the fields of the table. */
  private async checkView(userId: string, tableId: string, view: RecordView = {}) {
    const { sql } = await this.tables.open({ userId }, tableId, 'edit');
    matching(sql, view);
    sortKeys(sql, view.sort);
  }

  private async tableOf(userId: string, viewId: string): Promise<string> {
    const view = await this.prisma.view.findFirst({
      where: { id: viewId, table: tablesOf(userId) },
      select: { tableId: true },
    });
    if (!view) throw new NotFoundException('View not found');
    return view.tableId;
  }
}

const toJson = (value: RecordView | ViewLayout) => value as Prisma.InputJsonObject;

const toSavedView = ({
  view,
  layout,
  ...rest
}: Pick<ViewModel, keyof typeof summary>): SavedView => ({
  ...rest,
  view: view as RecordView,
  layout: layout as ViewLayout,
});
