import type { AutomationEvent, AutomationSettings, TableRecord } from '@gridbase/shared';
import {
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  type BeforeApplicationShutdown,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { sql } from 'kysely';
import { ENV } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import { PrismaService } from '../database/prisma.service.js';
import { FilesService } from '../files/files.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { FieldNames } from '../public-api/field-names.js';
import { DataTables } from '../tables/data-tables.js';
import { RecordEvents } from '../tables/record-events.js';
import { RecordsService } from '../tables/records.service.js';
import { TablesService } from '../tables/tables.service.js';
import { explain, post, signedHeaders, webhookKey } from './webhook.js';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

const MAX_AT_ONCE = 5;
/** How long to wait after each failed attempt. There is one attempt more than there are pauses. */
const PAUSES = [MINUTE, 5 * MINUTE, 30 * MINUTE, 2 * HOUR];
/** An automation that keeps failing is turned off. */
export const MAX_FAILED_IN_ROW = 10;
const MAX_BODY_BYTES = 5_000_000;
const KEEP_FOR = 7 * 24 * HOUR;

interface Run {
  id: string;
  automationId: string;
  event: AutomationEvent;
  recordIds: string[];
  test: boolean;
  attempts: number;
}

interface Outcome {
  done: boolean;
  answer?: number;
  problem?: string;
  /** Trying again would not help. */
  final?: boolean;
}

/** Sends what automations have to send. Runs wait in the database, so a restart loses nothing. */
@Injectable()
export class Dispatcher implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger(Dispatcher.name);
  /** By automation. One after the other, so that requests arrive in the right order. */
  private readonly running = new Map<string, Promise<void>>();
  private nextLook?: NodeJS.Timeout;
  private cleaning?: NodeJS.Timeout;
  private looking?: Promise<void>;
  private lookAgain = false;
  private stopped = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly dataTables: DataTables,
    private readonly tables: TablesService,
    private readonly records: RecordsService,
    private readonly files: FilesService,
    private readonly events: RecordEvents,
    @Inject(ENV) private readonly env: Env,
  ) {}

  onApplicationBootstrap() {
    this.events.onQueued(() => this.wake());
    this.cleaning = setInterval(() => void this.clean(), HOUR);
    void this.clean();
    this.wake();
  }

  async beforeApplicationShutdown() {
    this.stopped = true;
    clearInterval(this.cleaning);
    clearTimeout(this.nextLook);
    await this.looking;
    await Promise.all(this.running.values());
  }

  /** Looks for runs that are due. */
  wake() {
    if (this.stopped) return;
    if (this.looking) {
      this.lookAgain = true;
      return;
    }
    this.lookAgain = false;
    this.looking = this.look()
      .catch((error: unknown) => {
        this.report(error);
        this.wakeIn(MINUTE);
      })
      .finally(() => {
        this.looking = undefined;
        if (this.lookAgain) this.wake();
      });
  }

  /** The database is only asked when something is due, so that it can sleep in between. */
  private wakeIn(ms: number) {
    clearTimeout(this.nextLook);
    if (!this.stopped) this.nextLook = setTimeout(() => this.wake(), ms);
  }

  private async look() {
    clearTimeout(this.nextLook);
    const free = MAX_AT_ONCE - this.running.size;
    // Whatever ends looks again.
    if (free <= 0) return;
    for (const run of await this.claim(free)) {
      const ended = this.process(run)
        .catch((error: unknown) => this.report(error))
        .finally(() => {
          this.running.delete(run.automationId);
          this.wake();
        });
      this.running.set(run.automationId, ended);
    }
    const { rows } = await sql<{ ms: number | null }>`
      select (extract(epoch from min("nextAttemptAt") - now()) * 1000)::double precision as ms
      from public.automation_run
      where status = 'WAITING' and "automationId" <> all(${[...this.running.keys()]}::text[])`.execute(
      this.dataTables.db,
    );
    const ms = rows[0]?.ms;
    if (typeof ms === 'number') this.wakeIn(Math.min(Math.max(ms, 100), HOUR));
  }

  /** Takes the oldest run of each automation. If this server stops, it is due again soon. */
  private async claim(limit: number): Promise<Run[]> {
    const { rows } = await sql<Run>`
      update public.automation_run
      set attempts = attempts + 1, "nextAttemptAt" = now() + interval '2 minutes'
      where status = 'WAITING' and "nextAttemptAt" <= now() and id in (
        select id from public.automation_run where id in (
          select distinct on ("automationId") id from public.automation_run
          where status = 'WAITING' and "nextAttemptAt" <= now()
            and "automationId" <> all(${[...this.running.keys()]}::text[])
          order by "automationId", seq
        )
        limit ${limit} for update skip locked
      )
      returning id, "automationId", event, "recordIds", test, attempts`.execute(this.dataTables.db);
    return rows;
  }

  private async process(run: Run) {
    const automation = await this.prisma.automation.findUnique({
      where: { id: run.automationId },
      select: {
        settings: true,
        table: {
          select: {
            id: true,
            name: true,
            baseId: true,
            deletedAt: true,
            base: { select: { deletedAt: true } },
          },
        },
      },
    });
    if (!automation) return;
    const { deletedAt, base, ...table } = automation.table;
    if (deletedAt || base.deletedAt) {
      const problem = 'Nothing was sent, because the table is in the trash';
      await this.finish(run, { done: true, problem });
      return;
    }
    const { url } = automation.settings as Prisma.JsonObject as unknown as AutomationSettings;
    await this.finish(run, await this.send(run, url, table));
  }

  private async send(
    run: Run,
    url: string,
    { baseId, ...table }: { id: string; name: string; baseId: string },
  ): Promise<Outcome> {
    const records = await this.read(run, baseId, table.id);
    if (records.length === 0) {
      return { done: true, problem: 'Nothing was sent, because the records are gone' };
    }
    const body = JSON.stringify({
      type: `record.${run.event}`,
      timestamp: new Date().toISOString(),
      test: run.test,
      data: { baseId, table, records },
    });
    if (Buffer.byteLength(body) > MAX_BODY_BYTES) {
      return { done: false, final: true, problem: 'These records are too large to send' };
    }
    try {
      const key = webhookKey(this.env.BETTER_AUTH_SECRET, run.automationId);
      const headers = signedHeaders(key, run.id, body);
      const answer = await post(url, body, headers, this.env.privateWebhooks);
      const done = answer >= 200 && answer < 300;
      return { done, answer, problem: done ? undefined : `The server answered with ${answer}` };
    } catch (error) {
      return { done: false, problem: explain(error) };
    }
  }

  /** As they are now. Of deleted records only the ID is left. */
  private async read(run: Run, baseId: string, tableId: string) {
    if (run.event === 'deleted') return run.recordIds.map((id): Partial<TableRecord> => ({ id }));
    try {
      const { fields } = await this.tables.get({ baseId }, tableId);
      const names = new FieldNames(fields, 'name', (value) =>
        this.files.withLinks(value, this.env.WEB_URL),
      );
      const records = await this.records.findAll({ baseId }, tableId, run.recordIds);
      return records.map((record) => names.toRecord(record));
    } catch (error) {
      if (error instanceof NotFoundException) return [];
      throw error;
    }
  }

  private async finish(run: Run, { done, answer, problem, final }: Outcome) {
    const pause = run.test || final ? undefined : PAUSES[run.attempts - 1];
    const again = !done && pause !== undefined;
    await this.prisma.automationRun.updateMany({
      where: { id: run.id },
      data: {
        status: done ? 'DONE' : again ? 'WAITING' : 'FAILED',
        nextAttemptAt: again ? new Date(Date.now() + pause) : null,
        answer: answer ?? null,
        problem: problem ?? null,
      },
    });
    if (run.test || again) return;
    if (done) {
      await this.prisma.automation.updateMany({
        where: { id: run.automationId, failedInRow: { gt: 0 } },
        data: { failedInRow: 0 },
      });
      return;
    }
    await this.prisma.automation.updateMany({
      where: { id: run.automationId },
      data: { failedInRow: { increment: 1 } },
    });
    const { count } = await this.prisma.automation.updateMany({
      where: { id: run.automationId, enabled: true, failedInRow: { gte: MAX_FAILED_IN_ROW } },
      data: { enabled: false },
    });
    if (count > 0) await cancelWaiting(this.prisma, run.automationId);
  }

  private async clean() {
    try {
      const createdAt = { lt: new Date(Date.now() - KEEP_FOR) };
      await this.prisma.automationRun.deleteMany({ where: { createdAt } });
    } catch (error) {
      this.report(error);
    }
  }

  private report(error: unknown) {
    this.logger.error(error instanceof Error ? error.message : String(error));
  }
}

/** What an automation was about to send when it was turned off is not sent later. */
export async function cancelWaiting(prisma: PrismaService, automationId: string) {
  await prisma.automationRun.updateMany({
    where: { automationId, status: 'WAITING' },
    data: { status: 'FAILED', nextAttemptAt: null, problem: 'The automation was turned off' },
  });
}
