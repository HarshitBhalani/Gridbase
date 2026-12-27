import {
  can,
  type AiModel,
  type AiSettings,
  type BasePlan,
  type ConnectAiInput,
  type FilledCells,
  type FillInput,
} from '@gridbase/shared';
import {
  BadRequestException,
  HttpException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { RateLimiter } from '../common/rate-limiter.js';
import { ENV } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import { PrismaService } from '../database/prisma.service.js';
import { RecordsService } from '../tables/records.service.js';
import { TablesService } from '../tables/tables.service.js';
import { requireOwner, roleOf } from '../workspaces/roles.js';
import { Claude, type Connection } from './claude.js';
import { fillQuestion, toCells } from './fill.js';
import { openKey, sealKey } from './key-box.js';
import { planQuestion, toPlan } from './plan.js';

const DAY = 24 * 60 * 60_000;
/** For each workspace. Its owner pays for them. */
const REQUESTS_PER_DAY = 1000;

/** Claude works with the key of a workspace, for everyone in it, and changes nothing by itself. */
@Injectable()
export class AiService {
  private readonly limiter = new RateLimiter();

  constructor(
    private readonly prisma: PrismaService,
    private readonly tables: TablesService,
    private readonly records: RecordsService,
    private readonly claude: Claude,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async get(userId: string, workspaceId: string): Promise<AiSettings> {
    const canChange = can(await roleOf(this.prisma, userId, workspaceId), 'manage');
    const found = await this.find(workspaceId);
    return {
      connection: found && { model: found.model, hint: canChange ? found.key.slice(-4) : null },
      canChange,
    };
  }

  /** Only keeps what works. */
  async connect(userId: string, workspaceId: string, input: ConnectAiInput): Promise<AiSettings> {
    await requireOwner(this.prisma, userId, workspaceId);
    const key = input.key ?? (await this.find(workspaceId))?.key;
    if (!key) throw new BadRequestException('Enter a key');
    const { model } = input;
    await this.claude.check({ key, model });
    const connection = { key: sealKey(this.env.BETTER_AUTH_SECRET, workspaceId, key), model };
    await this.prisma.aiConnection.upsert({
      where: { workspaceId },
      create: { workspaceId, ...connection },
      update: connection,
    });
    return this.get(userId, workspaceId);
  }

  async disconnect(userId: string, workspaceId: string): Promise<void> {
    await requireOwner(this.prisma, userId, workspaceId);
    await this.prisma.aiConnection.deleteMany({ where: { workspaceId } });
  }

  async plan(
    userId: string,
    workspaceId: string,
    description: string,
    signal: AbortSignal,
  ): Promise<BasePlan> {
    await roleOf(this.prisma, userId, workspaceId, 'build');
    const connection = await this.connection(workspaceId);
    const today = new Date().toISOString().slice(0, 10);
    const answer = await this.claude.ask(connection, planQuestion(description, today), signal);
    const plan = toPlan(answer);
    if (plan.tables.length > 0) return plan;
    throw new BadRequestException('Claude found nothing to keep track of. Say more about it.');
  }

  async fill(
    userId: string,
    tableId: string,
    { fieldId, instruction, readFieldIds, recordIds }: FillInput,
    signal: AbortSignal,
  ): Promise<FilledCells> {
    const { baseId, name, fields } = await this.tables.get({ userId }, tableId, 'edit');
    const byId = new Map(fields.map((field) => [field.id, field]));
    const field = byId.get(fieldId);
    const read = readFieldIds.map((id) => byId.get(id));
    if (!field || !read.every((other) => other !== undefined)) {
      throw new NotFoundException('Field not found');
    }
    const records = await this.records.findAll({ userId }, tableId, recordIds);
    if (records.length === 0) return { cells: [] };
    const question = fillQuestion({ table: name, field, read, records, instruction });
    const { workspaceId } = await this.prisma.base.findUniqueOrThrow({
      where: { id: baseId },
      select: { workspaceId: true },
    });
    const connection = await this.connection(workspaceId);
    return toCells(field, records, await this.claude.ask(connection, question, signal));
  }

  /** For a request that costs money. */
  private async connection(workspaceId: string): Promise<Connection> {
    const connection = await this.find(workspaceId);
    if (!connection) throw new BadRequestException('Connect Claude to this workspace first');
    if (this.limiter.hit(workspaceId, DAY).count > REQUESTS_PER_DAY) {
      throw new HttpException('This workspace has used Claude too often today', 429);
    }
    return connection;
  }

  private async find(workspaceId: string): Promise<Connection | null> {
    const found = await this.prisma.aiConnection.findUnique({ where: { workspaceId } });
    const key = found && openKey(this.env.BETTER_AUTH_SECRET, workspaceId, found.key);
    return key ? { key, model: found.model as AiModel } : null;
  }
}
