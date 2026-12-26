import {
  Injectable,
  Logger,
  type BeforeApplicationShutdown,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import type { ApiRequestModel } from '../generated/prisma/models.js';

const FLUSH_EVERY = 1000;
const PURGE_EVERY = 60 * 60 * 1000;
const KEEP_FOR = 7 * 24 * 60 * 60 * 1000;
/** Protects memory while the database is not reachable. */
const MAX_WAITING = 5000;

export type LogEntry = Omit<ApiRequestModel, 'id'>;

/** Saves public API requests in batches, so that logging does not slow them down. */
@Injectable()
export class RequestLog implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger(RequestLog.name);
  private waiting: LogEntry[] = [];
  private timers: NodeJS.Timeout[] = [];

  constructor(private readonly prisma: PrismaService) {}

  onApplicationBootstrap() {
    this.timers = [
      setInterval(() => void this.flush(), FLUSH_EVERY),
      setInterval(() => void this.purge(), PURGE_EVERY),
    ];
    void this.purge();
  }

  async beforeApplicationShutdown() {
    this.timers.forEach(clearInterval);
    await this.flush();
  }

  add(entry: LogEntry) {
    if (this.waiting.length < MAX_WAITING) this.waiting.push(entry);
  }

  async flush() {
    if (this.waiting.length === 0) return;
    const entries = this.waiting;
    this.waiting = [];
    const lastUsed = new Map(entries.map(({ keyId, createdAt }) => [keyId, createdAt]));
    await this.run(async () => {
      await this.prisma.apiRequest.createMany({ data: entries });
      for (const [id, lastUsedAt] of lastUsed) {
        await this.prisma.apiKey.updateMany({ where: { id }, data: { lastUsedAt } });
      }
    });
  }

  private purge() {
    const before = new Date(Date.now() - KEEP_FOR);
    return this.run(async () => {
      await this.prisma.apiRequest.deleteMany({ where: { createdAt: { lt: before } } });
      await this.prisma.apiUsage.deleteMany({ where: { day: { lt: before } } });
    });
  }

  private async run(work: () => Promise<void>) {
    try {
      await work();
    } catch (error) {
      this.logger.error(error instanceof Error ? error.message : String(error));
    }
  }
}
