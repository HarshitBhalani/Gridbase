import {
  MAX_AUTOMATIONS,
  type AutomationDetail,
  type AutomationRun,
  type AutomationSettings,
  type CreateAutomationInput,
  type UpdateAutomationInput,
} from '@gridbase/shared';
import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { newId } from '../common/id.js';
import { ENV } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import type { AutomationModel, AutomationRunModel } from '../generated/prisma/models.js';
import { matching } from '../tables/record-query.js';
import { RecordsService } from '../tables/records.service.js';
import { TablesService } from '../tables/tables.service.js';
import { cancelWaiting, Dispatcher, MAX_FAILED_IN_ROW } from './dispatcher.js';
import { secretOf, webhookKey } from './webhook.js';

const SHOWN_RUNS = 50;
const NEW: AutomationSettings = { event: 'created', fieldIds: [], url: '' };
const detail = {
  id: true,
  name: true,
  tableId: true,
  enabled: true,
  settings: true,
  failedInRow: true,
} as const;

const memberOf = (userId: string) => ({ workspace: { members: { some: { userId } } } });
const toJson = (settings: AutomationSettings) => settings as unknown as Prisma.InputJsonObject;

/** As in WorkspacesService, anything the user may not see is reported as "not found". */
@Injectable()
export class AutomationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tables: TablesService,
    private readonly records: RecordsService,
    private readonly dispatcher: Dispatcher,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async list(userId: string, baseId: string): Promise<AutomationDetail[]> {
    const base = await this.prisma.base.findFirst({
      where: { id: baseId, ...memberOf(userId) },
      select: { id: true },
    });
    if (!base) throw new NotFoundException('Base not found');
    const automations = await this.prisma.automation.findMany({
      where: { table: { baseId } },
      select: detail,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return automations.map((automation) => this.toDetail(automation));
  }

  /** It starts turned off, because it does not know yet where to send records. */
  async create(userId: string, { name, tableId }: CreateAutomationInput) {
    const { baseId } = await this.tables.get({ userId }, tableId);
    const count = await this.prisma.automation.count({ where: { table: { baseId } } });
    if (count >= MAX_AUTOMATIONS) {
      throw new BadRequestException(`A base can have up to ${MAX_AUTOMATIONS} automations`);
    }
    const automation = await this.prisma.automation.create({
      data: { id: newId('auto'), tableId, name, settings: toJson(NEW) },
      select: detail,
    });
    return this.toDetail(automation);
  }

  async update(userId: string, id: string, { name, enabled, settings }: UpdateAutomationInput) {
    const before = await this.find(userId, id);
    if (enabled ?? before.enabled) {
      await this.requireWorking(userId, before.tableId, settings ?? before.settings);
    }
    const automation = await this.prisma.automation.update({
      where: { id },
      data: {
        name,
        enabled,
        settings: settings && toJson(settings),
        failedInRow: enabled ? 0 : undefined,
      },
      select: detail,
    });
    if (enabled === false) await cancelWaiting(this.prisma, id);
    return this.toDetail(automation);
  }

  async remove(userId: string, id: string): Promise<void> {
    await this.find(userId, id);
    await this.prisma.automation.deleteMany({ where: { id } });
  }

  async listRuns(userId: string, id: string): Promise<AutomationRun[]> {
    await this.find(userId, id);
    const runs = await this.prisma.automationRun.findMany({
      where: { automationId: id },
      orderBy: { seq: 'desc' },
      take: SHOWN_RUNS,
    });
    return runs.map(toRun);
  }

  /** Sends the first record right away, also while the automation is turned off. */
  async test(userId: string, id: string): Promise<AutomationRun> {
    const { tableId, settings } = await this.find(userId, id);
    await this.requireWorking(userId, tableId, settings);
    const { records } = await this.records.list({ userId }, tableId, {
      limit: 1,
      filter: settings.filter,
    });
    if (records.length === 0) {
      throw new BadRequestException('There is no record to send. Add one that fits first.');
    }
    return this.queue({
      automationId: id,
      event: settings.event,
      recordIds: records.map((record) => record.id),
      test: true,
    });
  }

  /** Sends the records of an earlier run again. */
  async repeat(userId: string, id: string, runId: string): Promise<AutomationRun> {
    await this.find(userId, id);
    const run = await this.prisma.automationRun.findFirst({
      where: { id: runId, automationId: id },
    });
    if (!run) throw new NotFoundException('Run not found');
    const { event, recordIds, test } = run;
    return this.queue({ automationId: id, event, recordIds, test });
  }

  private async queue(run: Omit<Prisma.AutomationRunUncheckedCreateInput, 'id'>) {
    const created = await this.prisma.automationRun.create({ data: { ...run, id: newId('run') } });
    this.dispatcher.wake();
    return toRun(created);
  }

  private async requireWorking(
    userId: string,
    tableId: string,
    { url, filter, fieldIds }: AutomationSettings,
  ) {
    if (!url) throw new BadRequestException('Enter the address to send records to');
    if (!this.env.privateWebhooks && !url.startsWith('https:')) {
      throw new BadRequestException('Enter an address that starts with https://');
    }
    const { fields } = await this.tables.get({ userId }, tableId);
    // Fails when a condition does not fit the fields.
    matching(fields, { filter });
    if (fieldIds.some((fieldId) => !fields.some((field) => field.id === fieldId))) {
      throw new BadRequestException('A field that this automation watches is gone');
    }
  }

  private async find(userId: string, id: string) {
    const automation = await this.prisma.automation.findFirst({
      where: { id, table: { base: memberOf(userId) } },
      select: detail,
    });
    if (!automation) throw new NotFoundException('Automation not found');
    return this.toDetail(automation);
  }

  private toDetail({
    failedInRow,
    settings,
    ...automation
  }: Pick<AutomationModel, keyof typeof detail>): AutomationDetail {
    return {
      ...automation,
      settings: settings as Prisma.JsonObject as unknown as AutomationSettings,
      secret: secretOf(webhookKey(this.env.BETTER_AUTH_SECRET, automation.id)),
      stopped: !automation.enabled && failedInRow >= MAX_FAILED_IN_ROW,
    };
  }
}

function toRun(run: AutomationRunModel): AutomationRun {
  const { id, test, recordIds, status, attempts, answer, problem } = run;
  return {
    id,
    event: run.event as AutomationRun['event'],
    test,
    recordCount: recordIds.length,
    status,
    attempts,
    nextAttemptAt: run.nextAttemptAt?.toISOString() ?? null,
    answer,
    problem,
    createdAt: run.createdAt.toISOString(),
  };
}
