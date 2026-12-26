import { Controller, Get, Inject, Logger, ServiceUnavailableException } from '@nestjs/common';
import type { Pool } from 'pg';
import { AllowAnonymous } from '@thallesp/nestjs-better-auth';
import { PG_POOL } from '../database/pg-pool.js';

@AllowAnonymous()
@Controller('health')
export class HealthController {
  private readonly logger = new Logger(HealthController.name);

  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  @Get()
  async check() {
    try {
      await this.pool.query('SELECT 1');
    } catch (error) {
      this.logger.error(error instanceof Error ? error.message : String(error));
      throw new ServiceUnavailableException({ status: 'error', database: 'down' });
    }
    return { status: 'ok', database: 'up' };
  }
}
