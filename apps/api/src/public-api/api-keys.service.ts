import {
  MAX_ACTIVE_API_KEYS,
  type ApiAccess,
  type ApiActivity,
  type ApiKeySummary,
  type CreateApiKeyInput,
  type CreatedApiKey,
} from '@gridbase/shared';
import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { newId } from '../common/id.js';
import { ENV } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import { PrismaService } from '../database/prisma.service.js';
import type { ApiKeyModel } from '../generated/prisma/models.js';

const KEY_PREFIX = 'gbk_';
const KEY_FORMAT = /^gbk_[0-9a-f]{64}$/;
const HINT_LENGTH = KEY_PREFIX.length + 6;
const DAY = 24 * 60 * 60 * 1000;
const LOG_LENGTH = 100;

export interface KeyInUse {
  id: string;
  baseId: string;
  workspaceId: string;
  access: ApiAccess;
}

const summary = {
  id: true,
  name: true,
  hint: true,
  access: true,
  createdAt: true,
  expiresAt: true,
  lastUsedAt: true,
  revokedAt: true,
} as const;

/** Keys are long and random, so a fast hash is enough: there is nothing to guess. */
const hashOf = (key: string) => createHash('sha256').update(key).digest('hex');

export const startOfDay = () => new Date(new Date().toISOString().slice(0, 10));

@Injectable()
export class ApiKeysService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async list(userId: string, baseId: string): Promise<ApiKeySummary[]> {
    await this.requireOwner(userId, baseId);
    const keys = await this.prisma.apiKey.findMany({
      where: { baseId },
      select: summary,
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
    });
    return keys.map(toSummary);
  }

  async create(userId: string, baseId: string, input: CreateApiKeyInput): Promise<CreatedApiKey> {
    await this.requireOwner(userId, baseId);
    const active = await this.prisma.apiKey.count({
      where: {
        baseId,
        revokedAt: null,
        OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
      },
    });
    if (active >= MAX_ACTIVE_API_KEYS) {
      throw new BadRequestException(
        `A base can have ${MAX_ACTIVE_API_KEYS} active keys. Revoke one that is not used.`,
      );
    }
    const key = KEY_PREFIX + randomBytes(32).toString('hex');
    const { name, access, expiresInDays } = input;
    const created = await this.prisma.apiKey.create({
      data: {
        id: newId('key'),
        baseId,
        name,
        access,
        hash: hashOf(key),
        hint: key.slice(0, HINT_LENGTH),
        expiresAt: expiresInDays === null ? null : new Date(Date.now() + expiresInDays * DAY),
      },
      select: summary,
    });
    return { ...toSummary(created), key };
  }

  /** The key stops working at once. It stays in the list, so its requests can be traced. */
  async revoke(userId: string, keyId: string): Promise<void> {
    const key = await this.prisma.apiKey.findUnique({
      where: { id: keyId },
      select: { baseId: true },
    });
    if (!key) throw new NotFoundException('API key not found');
    await this.requireOwner(userId, key.baseId, 'API key not found');
    await this.prisma.apiKey.updateMany({
      where: { id: keyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async activity(userId: string, baseId: string): Promise<ApiActivity> {
    const workspaceId = await this.requireOwner(userId, baseId);
    const [usage, requests] = await Promise.all([
      this.prisma.apiUsage.findUnique({
        where: { workspaceId_day: { workspaceId, day: startOfDay() } },
      }),
      this.prisma.apiRequest.findMany({
        where: { baseId },
        orderBy: { id: 'desc' },
        take: LOG_LENGTH,
        omit: { baseId: true },
      }),
    ]);
    const dailyLimit = this.env.API_RATE_PER_DAY;
    return {
      // Rejected requests are counted too.
      usedToday: Math.min(usage?.count ?? 0, dailyLimit),
      dailyLimit,
      requests: requests.map((request) => ({
        ...request,
        id: String(request.id),
        createdAt: request.createdAt.toISOString(),
      })),
    };
  }

  /** The key's access, or why it does not work. */
  async check(key: string): Promise<KeyInUse | string> {
    // Saves a database query for anything that cannot be a key.
    if (!KEY_FORMAT.test(key)) return 'Wrong API key';
    const found = await this.prisma.apiKey.findUnique({
      where: { hash: hashOf(key) },
      select: {
        id: true,
        baseId: true,
        access: true,
        expiresAt: true,
        revokedAt: true,
        base: { select: { workspaceId: true } },
      },
    });
    if (!found) return 'Wrong API key';
    if (found.revokedAt) return 'This API key was revoked';
    if (found.expiresAt && found.expiresAt <= new Date()) return 'This API key has expired';
    const { id, baseId, access, base } = found;
    return { id, baseId, access, workspaceId: base.workspaceId };
  }

  /** Counts a request, in one step so that parallel requests cannot slip past the limit. */
  async countToday(workspaceId: string): Promise<number> {
    const [row] = await this.prisma.$queryRaw<{ count: number }[]>`
      INSERT INTO api_usage ("workspaceId", day, count)
      VALUES (${workspaceId}, (now() AT TIME ZONE 'UTC')::date, 1)
      ON CONFLICT ("workspaceId", day) DO UPDATE SET count = api_usage.count + 1
      RETURNING count`;
    return row!.count;
  }

  private async requireOwner(userId: string, baseId: string, notFound = 'Base not found') {
    const base = await this.prisma.base.findFirst({
      where: { id: baseId, workspace: { members: { some: { userId } } } },
      select: {
        workspaceId: true,
        workspace: { select: { members: { where: { userId }, select: { role: true } } } },
      },
    });
    if (!base) throw new NotFoundException(notFound);
    if (base.workspace.members[0]?.role !== 'OWNER') {
      throw new ForbiddenException('Only the workspace owner can manage API keys');
    }
    return base.workspaceId;
  }
}

function toSummary(key: Pick<ApiKeyModel, keyof typeof summary>): ApiKeySummary {
  return {
    ...key,
    createdAt: key.createdAt.toISOString(),
    expiresAt: key.expiresAt?.toISOString() ?? null,
    lastUsedAt: key.lastUsedAt?.toISOString() ?? null,
    revokedAt: key.revokedAt?.toISOString() ?? null,
  };
}
