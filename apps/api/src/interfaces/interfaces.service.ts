import {
  can,
  MAX_INTERFACES,
  MAX_PAGES,
  type CreatePageInput,
  type ElementData,
  type ElementDataInput,
  type InterfaceSummary,
  type InterfaceView,
  type PageContent,
  type PageDetail,
  type PageElement,
  type PageSummary,
  type Right,
  type UpdatePageInput,
  type ViewElement,
} from '@gridbase/shared';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { newId } from '../common/id.js';
import { newToken } from '../common/visitors.js';
import { PrismaService } from '../database/prisma.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { basesOf, requireBase } from '../workspaces/roles.js';
import { ElementDataService } from './element-data.service.js';

const FIRST_PAGE = 'Page 1';
const EMPTY: PageContent = { elements: [] };
/** Keeps one page from taking all database connections. */
const ELEMENTS_AT_ONCE = 3;

const pageSummary = { id: true, name: true } as const;
const inOrder = [
  { position: 'asc' },
  { id: 'asc' },
] satisfies Prisma.PageOrderByWithRelationInput[];
const summary = {
  id: true,
  name: true,
  shareToken: true,
  pages: { select: pageSummary, orderBy: inOrder },
} satisfies Prisma.InterfaceSelect;
const detail = {
  ...pageSummary,
  interfaceId: true,
  interface: { select: { baseId: true } },
  draft: true,
  published: true,
  publishedAt: true,
} satisfies Prisma.PageSelect;

/** Whose view of a page: a member can be allowed to change records, a visitor never is. */
type Viewer = { userId: string } | { shareToken: string };

/**
 * As in WorkspacesService, anything the user may not see is reported as "not found". Everyone in
 * the workspace can see interfaces, and those who build the base can change them.
 */
@Injectable()
export class InterfacesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly elementData: ElementDataService,
  ) {}

  async list(userId: string, baseId: string): Promise<InterfaceSummary[]> {
    const { role } = await requireBase(this.prisma, userId, baseId);
    const interfaces = await this.prisma.interface.findMany({
      where: { baseId },
      select: summary,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    if (can(role, 'build')) return interfaces;
    return interfaces.map((item) => ({ ...item, shareToken: null }));
  }

  async create(userId: string, baseId: string, name: string): Promise<InterfaceSummary> {
    await requireBase(this.prisma, userId, baseId, 'build');
    if ((await this.prisma.interface.count({ where: { baseId } })) >= MAX_INTERFACES) {
      throw new BadRequestException(`A base can have up to ${MAX_INTERFACES} interfaces`);
    }
    return this.prisma.interface.create({
      data: {
        id: newId('ifc'),
        baseId,
        name,
        pages: {
          create: { id: newId('pag'), name: FIRST_PAGE, position: 0, draft: toJson(EMPTY) },
        },
      },
      select: summary,
    });
  }

  async rename(userId: string, id: string, name: string): Promise<InterfaceSummary> {
    await this.requireInterface(userId, id);
    return this.prisma.interface.update({ where: { id }, data: { name }, select: summary });
  }

  async remove(userId: string, id: string): Promise<void> {
    await this.requireInterface(userId, id);
    await this.prisma.interface.deleteMany({ where: { id } });
  }

  /** Sharing again makes a new link, so an old one never comes back to life. */
  async share(userId: string, id: string, shared: boolean): Promise<InterfaceSummary> {
    const { shareToken } = await this.requireInterface(userId, id);
    const token = shared ? (shareToken ?? newToken()) : null;
    return this.prisma.interface.update({
      where: { id },
      data: { shareToken: token },
      select: summary,
    });
  }

  async createPage(
    userId: string,
    interfaceId: string,
    { name, content = EMPTY }: CreatePageInput,
  ): Promise<PageSummary> {
    const { pages } = await this.requireInterface(userId, interfaceId);
    if (pages.length >= MAX_PAGES) {
      throw new BadRequestException(`An interface can have up to ${MAX_PAGES} pages`);
    }
    const last = await this.prisma.page.aggregate({
      where: { interfaceId },
      _max: { position: true },
    });
    return this.prisma.page.create({
      data: {
        id: newId('pag'),
        interfaceId,
        name,
        position: (last._max.position ?? -1) + 1,
        draft: toJson(content),
      },
      select: pageSummary,
    });
  }

  async reorderPages(userId: string, interfaceId: string, pageIds: string[]): Promise<void> {
    const { pages } = await this.requireInterface(userId, interfaceId);
    const given = new Set(pageIds);
    if (pageIds.length !== pages.length || pages.some(({ id }) => !given.has(id))) {
      throw new ConflictException('The pages of this interface have changed. Load it again.');
    }
    await this.prisma.$transaction(
      pageIds.map((id, position) =>
        this.prisma.page.updateMany({ where: { id, interfaceId }, data: { position } }),
      ),
    );
  }

  async getPage(userId: string, pageId: string, right?: Right): Promise<PageDetail> {
    const page = await this.prisma.page.findFirst({
      where: { id: pageId, interface: { base: basesOf(userId) } },
      select: detail,
    });
    if (!page) throw new NotFoundException('Page not found');
    await requireBase(this.prisma, userId, page.interface.baseId, right);
    return toPage(page);
  }

  async updatePage(
    userId: string,
    pageId: string,
    { name, draft }: UpdatePageInput,
  ): Promise<PageDetail> {
    await this.getPage(userId, pageId, 'build');
    return this.changePage(pageId, { name, draft: draft && toJson(draft) });
  }

  async publishPage(userId: string, pageId: string): Promise<PageDetail> {
    const { draft } = await this.getPage(userId, pageId, 'build');
    return this.changePage(pageId, { published: toJson(draft), publishedAt: new Date() });
  }

  async unpublishPage(userId: string, pageId: string): Promise<PageDetail> {
    await this.getPage(userId, pageId, 'build');
    return this.changePage(pageId, { published: Prisma.DbNull, publishedAt: null });
  }

  /** Puts the published version back into the editor. */
  async discardDraft(userId: string, pageId: string): Promise<PageDetail> {
    await this.getPage(userId, pageId, 'build');
    const page = await this.prisma.page.findUnique({
      where: { id: pageId },
      select: { published: true },
    });
    if (!page?.published) throw new BadRequestException('This page was not published yet');
    return this.changePage(pageId, { draft: page.published });
  }

  async removePage(userId: string, pageId: string): Promise<void> {
    await this.getPage(userId, pageId, 'build');
    await this.prisma.page.deleteMany({ where: { id: pageId } });
  }

  /** What an element that is being set up would show. */
  async preview(
    userId: string,
    baseId: string,
    { element, cursor }: ElementDataInput,
  ): Promise<ElementData> {
    await requireBase(this.prisma, userId, baseId, 'build');
    if (element.type === 'text') throw new BadRequestException('A text has no records');
    return this.elementData.read(baseId, element, { cursor, member: true });
  }

  /** The published pages, with everything that the open one shows. Without `pageId`, the first. */
  async view(viewer: Viewer, interfaceId?: string, pageId?: string): Promise<InterfaceView> {
    const { baseId, pages, ...rest } = await this.published(viewer, interfaceId);
    const open = pageId === undefined ? pages[0] : pages.find(({ id }) => id === pageId);
    if (!open && pageId !== undefined) throw new NotFoundException('Page not found');
    const elements = open ? contentOf(open.published).elements : [];
    const reader = {
      member: 'userId' in viewer,
      canEdit:
        'userId' in viewer &&
        can((await requireBase(this.prisma, viewer.userId, baseId)).role, 'edit'),
    };
    const shown: ViewElement[] = [];
    for (let index = 0; index < elements.length; index += ELEMENTS_AT_ONCE) {
      const some = elements.slice(index, index + ELEMENTS_AT_ONCE);
      shown.push(...(await Promise.all(some.map((item) => this.show(baseId, item, reader)))));
    }
    return {
      ...rest,
      pages: pages.map(({ id, name }) => ({ id, name })),
      page: open ? { id: open.id, name: open.name, elements: shown } : null,
    };
  }

  /** The next records of a grid or list on a published page. */
  async viewMore(
    viewer: Viewer,
    pageId: string,
    elementId: string,
    cursor: string,
    interfaceId?: string,
  ): Promise<ElementData> {
    const { baseId, pages } = await this.published(viewer, interfaceId);
    const page = pages.find(({ id }) => id === pageId);
    const element = page && contentOf(page.published).elements.find(({ id }) => id === elementId);
    if (element?.type !== 'grid' && element?.type !== 'list') {
      throw new NotFoundException('Element not found');
    }
    const member = 'userId' in viewer;
    return forViewer(await this.elementData.read(baseId, element, { cursor, member }));
  }

  private async published(viewer: Viewer, interfaceId?: string) {
    const found = await this.prisma.interface.findFirst({
      where:
        'userId' in viewer
          ? { id: interfaceId, base: basesOf(viewer.userId) }
          : { shareToken: viewer.shareToken, base: { deletedAt: null } },
      select: {
        id: true,
        name: true,
        baseId: true,
        pages: {
          where: { publishedAt: { not: null } },
          select: { ...pageSummary, published: true },
          orderBy: inOrder,
        },
      },
    });
    if (!found) throw new NotFoundException('Interface not found');
    return found;
  }

  private async show(
    baseId: string,
    element: PageElement,
    { member, canEdit }: { member: boolean; canEdit: boolean },
  ): Promise<ViewElement> {
    const { id, title, width } = element;
    const common = { id, title, width };
    if (element.type === 'text') return { ...common, type: 'text', text: element.text };
    const data = forViewer(await this.elementData.read(baseId, element, { member }));
    switch (element.type) {
      case 'number':
        return { ...common, type: 'number', data };
      case 'chart':
        return { ...common, type: 'chart', height: element.height, shape: element.shape, data };
      default: {
        const { type, height, editable, tableId } = element;
        return { ...common, type, height, editIn: canEdit && editable ? tableId : null, data };
      }
    }
  }

  private changePage(id: string, data: Prisma.PageUpdateInput): Promise<PageDetail> {
    return this.prisma.page.update({ where: { id }, data, select: detail }).then(toPage);
  }

  /** For changing an interface. */
  private async requireInterface(userId: string, id: string): Promise<InterfaceSummary> {
    const found = await this.prisma.interface.findFirst({
      where: { id, base: basesOf(userId) },
      select: { ...summary, baseId: true },
    });
    if (!found) throw new NotFoundException('Interface not found');
    const { baseId, ...item } = found;
    await requireBase(this.prisma, userId, baseId, 'build');
    return item;
  }
}

/** The reason names fields and settings, which only matter to those who build the page. */
const forViewer = (data: ElementData): ElementData =>
  data.kind === 'broken' ? { kind: 'broken', reason: 'This part of the page is not set up' } : data;

const toJson = (content: PageContent) => content as unknown as Prisma.InputJsonObject;
const contentOf = (json: unknown) => json as PageContent;

function toPage({
  interface: { baseId },
  draft,
  published,
  publishedAt,
  ...page
}: Prisma.PageGetPayload<{ select: typeof detail }>): PageDetail {
  return {
    ...page,
    baseId,
    draft: contentOf(draft),
    publishedAt: publishedAt?.toISOString() ?? null,
    // Both come from the database, which keeps the keys of an object in one fixed order.
    changed: JSON.stringify(draft) !== JSON.stringify(published),
  };
}
