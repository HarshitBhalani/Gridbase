import { HISTORY_DAYS } from '@gridbase/shared';
import {
  Injectable,
  Logger,
  type BeforeApplicationShutdown,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';

const HOUR = 60 * 60 * 1000;
const EVERY = 6 * HOUR;

/** Forgets what was done to records after a while. */
@Injectable()
export class HistoryCleaner implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger(HistoryCleaner.name);
  private timer?: NodeJS.Timeout;
  private running = Promise.resolve();

  constructor(private readonly prisma: PrismaService) {}

  onApplicationBootstrap() {
    this.timer = setInterval(() => void this.run(), EVERY);
    void this.run();
  }

  async beforeApplicationShutdown() {
    clearInterval(this.timer);
    await this.running;
  }

  run(): Promise<void> {
    this.running = this.running
      .then(() => this.clean())
      .catch((error: unknown) => {
        this.logger.error(error instanceof Error ? error.message : String(error));
      });
    return this.running;
  }

  private async clean() {
    const createdAt = { lt: new Date(Date.now() - HISTORY_DAYS * 24 * HOUR) };
    await this.prisma.recordChange.deleteMany({ where: { createdAt } });
  }
}
