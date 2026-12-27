import { TRASH_DAYS } from '@gridbase/shared';
import {
  Injectable,
  Logger,
  type BeforeApplicationShutdown,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import { REMOVED_AT_ONCE, TrashService } from './trash.service.js';

const HOUR = 60 * 60 * 1000;
const EVERY = 6 * HOUR;

/** Removes for good what has been in the trash for long enough. */
@Injectable()
export class TrashCleaner implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger(TrashCleaner.name);
  private timer?: NodeJS.Timeout;
  private running = Promise.resolve();
  private stopped = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly trash: TrashService,
  ) {}

  onApplicationBootstrap() {
    this.timer = setInterval(() => void this.run(), EVERY);
    void this.run();
  }

  async beforeApplicationShutdown() {
    this.stopped = true;
    clearInterval(this.timer);
    await this.running;
  }

  run(): Promise<void> {
    this.running = this.running
      .then(() => this.clean())
      .catch((error: unknown) => this.report(error));
    return this.running;
  }

  private async clean() {
    const before = new Date(Date.now() - TRASH_DAYS * 24 * HOUR);
    const old = { where: { deletedAt: { lt: before } }, select: { id: true } } as const;
    const { base, table, field } = this.prisma;
    await this.each(await base.findMany(old), (id) => this.trash.removeBase(id, before));
    await this.each(await table.findMany(old), (id) => this.trash.removeTable(id, before));
    await this.each(await field.findMany(old), (id) => this.trash.removeField(id, before));
    await this.each(await table.findMany({ select: { id: true } }), async (id) => {
      let count: number;
      do count = await this.trash.removeOldRecords(id, before);
      while (count === REMOVED_AT_ONCE && !this.stopped);
    });
  }

  /** What cannot be removed now is tried again next time, and does not keep the rest from it. */
  private async each(items: { id: string }[], remove: (id: string) => Promise<unknown>) {
    for (const { id } of items) {
      if (this.stopped) return;
      await remove(id).catch((error: unknown) => this.report(error));
    }
  }

  private report(error: unknown) {
    this.logger.error(error instanceof Error ? error.message : String(error));
  }
}
