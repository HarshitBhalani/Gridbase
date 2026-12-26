import {
  MAX_CHART_GROUPS,
  RECORDS_PER_ELEMENT,
  type ChartGroup,
  type DateInterval,
  type ElementData,
  type ElementOf,
  type Field,
  type PageElement,
  type TableDetail,
} from '@gridbase/shared';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { sql, type RawBuilder } from 'kysely';
import { FilesService } from '../files/files.service.js';
import { DataTables } from '../tables/data-tables.js';
import { matching } from '../tables/record-query.js';
import { asTable, RecordsService, reportFailedRead } from '../tables/records.service.js';
import { TablesService } from '../tables/tables.service.js';

type Calculated = ElementOf<'number' | 'chart'>;
const NUMBER_TOO_LARGE = '22003';

/** Reads what the elements of a page show. */
@Injectable()
export class ElementDataService {
  constructor(
    private readonly tables: TablesService,
    private readonly records: RecordsService,
    private readonly dataTables: DataTables,
    private readonly files: FilesService,
  ) {}

  /** For callers that have already checked access to the base. */
  async read(
    baseId: string,
    element: Exclude<PageElement, { type: 'text' }>,
    cursor?: string,
  ): Promise<ElementData> {
    try {
      const table = await this.tables.get({ baseId }, element.tableId);
      switch (element.type) {
        case 'number':
          return { kind: 'number', value: await this.calculate(table, element) };
        case 'chart':
          return await this.group(table, element);
        default:
          return await this.list(table, element, cursor);
      }
    } catch (error) {
      // A table, field or choice was deleted. One broken element must not take the page with it,
      // and must never show more than it was set up to show.
      if (error instanceof BadRequestException || error instanceof NotFoundException) {
        return { kind: 'broken', reason: error.message };
      }
      throw error;
    }
  }

  private async list(
    table: TableDetail,
    { fields: shown, filter, sort }: ElementOf<'grid' | 'list'>,
    cursor?: string,
  ): Promise<ElementData> {
    const fields = shown.flatMap((id) => table.fields.find((field) => field.id === id) ?? []);
    const page = await this.records.list({ baseId: table.baseId }, table.id, {
      filter,
      sort,
      cursor,
      limit: RECORDS_PER_ELEMENT,
    });
    // Visitors must not receive fields that they do not see. They have no login to open files with.
    const records = page.records.map(({ values, ...record }) => ({
      ...record,
      values: Object.fromEntries(
        fields.map(({ id }) => [id, this.files.withLinks(values[id] ?? null)]),
      ),
    }));
    return { kind: 'records', fields, page: { ...page, records } };
  }

  private async calculate(table: TableDetail, element: Calculated): Promise<number | null> {
    const { value } = await this.matches(table, element)
      .select(calculation(table.fields, element).as('value'))
      .executeTakeFirstOrThrow()
      .catch(reportFailedCalculation);
    return value;
  }

  private async group(table: TableDetail, element: ElementOf<'chart'>): Promise<ElementData> {
    const field = table.fields.find(({ id }) => id === element.groupBy);
    if (!field) throw new BadRequestException('Choose a field to group by');
    const { key, order } = grouping(field, element.interval);
    const value = calculation(table.fields, element);
    let query = this.matches(table, element)
      .select([key.as('key'), value.as('value')])
      .groupBy(sql`1`)
      .limit(MAX_CHART_GROUPS + 1);
    if (field.type === 'DATE') query = query.where(sql.ref(field.id), 'is not', null);
    for (const part of order) query = query.orderBy(part);
    const rows = await query.execute().catch(reportFailedCalculation);

    const more = rows.length > MAX_CHART_GROUPS;
    const found = rows.slice(0, MAX_CHART_GROUPS);
    if (field.type === 'DATE') {
      // Nothing happened in the missing months, so there is no average either.
      const missing = element.calculation === 'count' || element.calculation === 'sum' ? 0 : null;
      const groups = withoutGaps(found as Dated[], element.interval, missing);
      return { kind: 'chart', ...groups, more: more || groups.more };
    }
    return { kind: 'chart', groups: found.map((row) => toGroup(row, field)), more };
  }

  private matches(table: TableDetail, { filter }: Calculated) {
    return this.dataTables.db
      .selectFrom(asTable(table.id))
      .where('deleted_at', 'is', null)
      .where(matching(table.fields, { filter }));
  }
}

function calculation(
  fields: Field[],
  { calculation: kind, fieldId }: Calculated,
): RawBuilder<number | null> {
  if (kind === 'count') return sql`count(*)::double precision`;
  const field = fields.find(({ id }) => id === fieldId);
  if (field?.type !== 'NUMBER') throw new BadRequestException('Choose a number field');
  const column = sql.ref(field.id);
  switch (kind) {
    case 'sum':
      return sql`coalesce(sum(${column}), 0)`;
    case 'average':
      return sql`avg(${column})`;
    case 'min':
      return sql`min(${column})`;
    case 'max':
      return sql`max(${column})`;
  }
}

const LABEL_LENGTH = 100;

function grouping(field: Field, interval: DateInterval) {
  const column = sql.ref(field.id);
  switch (field.type) {
    case 'DATE':
      // The latest ones matter most when there are too many.
      return {
        key: sql<unknown>`to_char(date_trunc(${sql.lit(interval)}, ${column}::timestamp), 'YYYY-MM-DD')`,
        order: [sql`1 desc`],
      };
    case 'SELECT': {
      const ids = field.choices.map(({ id }) => id);
      return {
        key: sql<unknown>`${column}`,
        order: [sql`array_position(${ids}::text[], ${column}) nulls last`],
      };
    }
    case 'NUMBER':
      return { key: sql<unknown>`${column}`, order: [sql`1 nulls last`] };
    case 'CHECKBOX':
      return { key: sql<unknown>`${column}`, order: [sql`1 desc`] };
    case 'TEXT':
      return {
        key: sql<unknown>`left(${column}, ${sql.lit(LABEL_LENGTH)})`,
        order: [sql`2 desc nulls last`, sql`1`],
      };
    case 'FILES':
      throw new BadRequestException('Files cannot be grouped');
  }
}

function toGroup({ key, value }: { key: unknown; value: number | null }, field: Field): ChartGroup {
  if (field.type === 'CHECKBOX') return { label: key ? 'Checked' : 'Not checked', value };
  if (field.type === 'SELECT') {
    return { label: field.choices.find(({ id }) => id === key)?.name ?? null, value };
  }
  return { label: key === null ? null : String(key as string | number), value };
}

interface Dated {
  /** The first day of the day, month or year. */
  key: string;
  value: number | null;
}

const labels: Record<DateInterval, Intl.DateTimeFormatOptions> = {
  day: { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' },
  month: { month: 'short', year: 'numeric', timeZone: 'UTC' },
  year: { year: 'numeric', timeZone: 'UTC' },
};

/** Turns rows from new to old into groups from old to new, with one for every date between. */
export function withoutGaps(rows: Dated[], interval: DateInterval, missing: number | null) {
  const first = rows.at(-1);
  if (!first) return { groups: [], more: false };
  const values = new Map(rows.map(({ key, value }) => [key, value]));
  const format = new Intl.DateTimeFormat('en-GB', labels[interval]);
  const groups: ChartGroup[] = [];
  const date = new Date(`${rows[0]!.key}T00:00:00Z`);
  const isoDate = () => date.toISOString().slice(0, 10);
  while (groups.length < MAX_CHART_GROUPS && isoDate() >= first.key) {
    const value = values.get(isoDate());
    groups.push({ label: format.format(date), value: value === undefined ? missing : value });
    if (interval === 'day') date.setUTCDate(date.getUTCDate() - 1);
    else if (interval === 'month') date.setUTCMonth(date.getUTCMonth() - 1);
    else date.setUTCFullYear(date.getUTCFullYear() - 1);
  }
  return { groups: groups.reverse(), more: isoDate() >= first.key };
}

function reportFailedCalculation(error: unknown): never {
  if ((error as { code?: string }).code === NUMBER_TOO_LARGE) {
    throw new BadRequestException('These numbers are too large to add up');
  }
  reportFailedRead(error);
}
