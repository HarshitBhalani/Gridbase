import {
  Inject,
  Injectable,
  Logger,
  type BeforeApplicationShutdown,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { sql } from 'kysely';
import { PrismaService } from '../database/prisma.service.js';
import { DATA_SCHEMA, DataTables } from '../tables/data-tables.js';
import { STORAGE } from './files.service.js';
import type { Storage } from './storage.js';

const EVERY = 6 * 60 * 60 * 1000;
/** Long enough to undo a change, or to use a file after its upload. */
const KEEP_UNUSED = '1 day';

/**
 * Deletes files that no record uses any more. Records, fields and tables in the trash still use
 * theirs, so nothing here may leave these out.
 */
@Injectable()
export class FileCleaner implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger(FileCleaner.name);
  private timer?: NodeJS.Timeout;
  private running = Promise.resolve();
  private stopped = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly dataTables: DataTables,
    @Inject(STORAGE) private readonly storage: Storage | null,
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
      .catch((error: unknown) => {
        this.logger.error(error instanceof Error ? error.message : String(error));
      });
    return this.running;
  }

  private async clean() {
    if (!this.storage) return;
    const tables = await this.prisma.table.findMany({
      where: { files: { some: {} } },
      select: { id: true, fields: { where: { type: 'FILES' }, select: { id: true } } },
    });
    for (const { id, fields } of tables) {
      if (this.stopped) return;
      try {
        await this.findUnused(
          id,
          fields.map((field) => field.id),
        );
      } catch (error) {
        // The table or a field was removed for good meanwhile. The next look finds what is left.
        if (!['42P01', '42703'].includes((error as { code?: string }).code ?? '')) throw error;
      }
    }

    const { rows } = await sql<{ id: string }>`
      select id from public.file
      where "tableId" is null or "unusedSince" < now() - ${KEEP_UNUSED}::interval`.execute(
      this.dataTables.db,
    );
    for (const { id } of rows) {
      if (this.stopped) return;
      await this.remove(id, this.storage);
    }
  }

  private async findUnused(tableId: string, columns: string[]) {
    const table = sql.id(DATA_SCHEMA, tableId);
    const used =
      columns.length === 0
        ? sql`select null::text as id where false`
        : sql.join(
            columns.map(
              (column) => sql`
                select file->>'id' as id from ${table}, jsonb_array_elements(${sql.ref(column)}) file`,
            ),
            sql` union `,
          );
    await sql`
      with used as materialized (${used}), changed as (
        select file.id, used.id is null as unused
        from public.file left join used on used.id = file.id
        where file."tableId" = ${tableId} and ("unusedSince" is null) = (used.id is null)
      )
      update public.file set "unusedSince" = case when changed.unused then now() end
      from changed where file.id = changed.id`.execute(this.dataTables.db);
  }

  /** The row goes only together with the content, so that a failure is repeated next time. */
  private async remove(id: string, storage: Storage) {
    await this.dataTables.db.transaction().execute(async (db) => {
      // It may have been used again a moment ago.
      const { rows } = await sql`
        delete from public.file
        where id = ${id}
          and ("tableId" is null or "unusedSince" < now() - ${KEEP_UNUSED}::interval)
        returning id`.execute(db);
      if (rows.length > 0) await storage.remove(id);
    });
  }
}
