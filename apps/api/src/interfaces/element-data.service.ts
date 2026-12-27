import {
  canSort,
  MAX_CHART_GROUPS,
  numberOptionsOf,
  RECORDS_PER_ELEMENT,
  showCell,
  valueTypeOf,
  type Calculation,
  type CellValue,
  type ChartGroup,
  type DateInterval,
  type ElementData,
  type ElementOf,
  type Field,
  type FieldResult,
  type PageElement,
  type Reference,
} from '@gridbase/shared';
import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { sql, type RawBuilder } from 'kysely';
import { seal, unseal } from '../common/sealed.js';
import { ENV } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import { FilesService } from '../files/files.service.js';
import { DataTables } from '../tables/data-tables.js';
import { matching } from '../tables/record-query.js';
import { asTable, RecordsService, reportFailedRead } from '../tables/records.service.js';
import type { TableSql } from '../tables/table-sql.js';
import { TablesService } from '../tables/tables.service.js';

type Calculated = ElementOf<'number' | 'chart'>;

const CURSORS = 'cursors of visitors';

interface Reader {
  /** Where the next records of a list start. */
  cursor?: string;
  /** Only for people of the workspace: they get to know everything about the shown fields. */
  member?: boolean;
}

interface Numbers {
  number: RawBuilder<unknown>;
  options?: FieldResult['options'];
}

interface Grouping {
  key: RawBuilder<unknown>;
  order: RawBuilder<unknown>;
}

/** Reads what the elements of a page show. */
@Injectable()
export class ElementDataService {
  constructor(
    private readonly tables: TablesService,
    private readonly records: RecordsService,
    private readonly dataTables: DataTables,
    private readonly files: FilesService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** For callers that have already checked access to the base. */
  async read(
    baseId: string,
    element: Exclude<PageElement, { type: 'text' }>,
    reader: Reader = {},
  ): Promise<ElementData> {
    try {
      const { sql: cells } = await this.tables.open({ baseId }, element.tableId);
      switch (element.type) {
        case 'number':
          return await this.calculate(cells, element);
        case 'chart':
          return await this.group(cells, element);
        default:
          return await this.list(baseId, cells, element, reader);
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
    baseId: string,
    cells: TableSql,
    { id, fields: shown, filter, sort }: ElementOf<'grid' | 'list'>,
    { cursor: given, member }: Reader,
  ): Promise<ElementData> {
    const fields = shown.flatMap((id) => cells.fields.find((field) => field.id === id) ?? []);
    const cursor = given && !member ? this.openCursor(id, given) : given;
    const query = { filter, sort, cursor, limit: RECORDS_PER_ELEMENT };
    const page = await this.records.list({ baseId }, cells.tableId, query, shown);
    // Visitors must not receive fields that they do not see. They have no login to open files with.
    const records = page.records.map(({ values, ...record }) => ({
      ...record,
      values: Object.fromEntries(
        fields.map((field) => {
          const value = this.files.withLinks(values[field.id] ?? null);
          return [field.id, member ? value : withoutPerson(field, value)];
        }),
      ),
    }));
    return {
      kind: 'records',
      fields: member ? fields : fields.map(forVisitor),
      page: {
        ...page,
        records,
        nextCursor:
          page.nextCursor && !member
            ? seal(this.env.BETTER_AUTH_SECRET, CURSORS, id, page.nextCursor)
            : page.nextCursor,
      },
    };
  }

  /**
   * A cursor holds what the last record is sorted by, which may be in a field that is not shown.
   * So visitors can neither read theirs nor make one up.
   */
  private openCursor(elementId: string, sealed: string): string {
    const cursor = unseal(this.env.BETTER_AUTH_SECRET, CURSORS, elementId, sealed);
    if (cursor === null) throw new BadRequestException('Invalid cursor');
    return cursor;
  }

  private async calculate(cells: TableSql, element: ElementOf<'number'>): Promise<ElementData> {
    const { number, options } = numberOf(cells, element);
    const { value } = await this.matches(cells, element)
      .select(calculations[element.calculation](number).as('value'))
      .executeTakeFirstOrThrow()
      .catch(reportFailedRead);
    return { kind: 'number', value: toNumber(value), options };
  }

  private async group(cells: TableSql, element: ElementOf<'chart'>): Promise<ElementData> {
    const field = fieldOf(cells, element.groupBy, 'Choose a field to group by');
    const { key, order } = grouping(cells, field, element.interval);
    const { number, options } = numberOf(cells, element);
    const byDate = ['DATE', 'DATETIME'].includes(valueTypeOf(field));
    const rows = await this.dataTables.db
      .selectFrom(
        this.matches(cells, element)
          .select([key.as('key'), number.as('number')])
          .as('record'),
      )
      .select(['key', calculations[element.calculation](sql.ref('number')).as('value')])
      .$if(byDate, (query) => query.where('key', 'is not', null))
      .groupBy('key')
      .orderBy(order)
      .orderBy('key')
      .limit(MAX_CHART_GROUPS + 1)
      .execute()
      .catch(reportFailedRead);

    const more = rows.length > MAX_CHART_GROUPS;
    const found = rows
      .slice(0, MAX_CHART_GROUPS)
      .map(({ key, value }) => ({ key, value: toNumber(value) }));
    if (byDate) {
      // Nothing happened in the missing months, so there is no average either.
      const missing = element.calculation === 'count' || element.calculation === 'sum' ? 0 : null;
      const dated = withoutGaps(found as Dated[], element.interval, missing);
      return { kind: 'chart', groups: dated.groups, more: more || dated.more, options };
    }
    const groups = found.map(({ key, value }) => ({ label: labelOf(field, key), value }));
    return { kind: 'chart', groups, more, options };
  }

  private matches(cells: TableSql, { filter }: Calculated) {
    return this.dataTables.db
      .selectFrom(asTable(cells.tableId))
      .where('deleted_at', 'is', null)
      .where(matching(cells, { filter }));
  }
}

/** Their name is all that visitors need to know of people. */
const withoutPerson = ({ type }: Field, value: CellValue): CellValue =>
  value && ['USER', 'CREATED_BY', 'UPDATED_BY'].includes(type)
    ? { ...(value as Reference), id: '' }
    : value;

/** Only what is needed to show the cells: no formulas, and nothing about fields that are hidden. */
function forVisitor({ id, name, type, width, choices, options, result }: Field): Field {
  const { format, decimals, currency, max, label } = options;
  return {
    id,
    name,
    type,
    width,
    choices,
    options: { format, decimals, currency, max, label },
    result: result && {
      ...result,
      problem: result.problem && 'This field does not work at the moment',
    },
  };
}

function fieldOf(cells: TableSql, id: string | undefined, missing: string): Field {
  const field = cells.fields.find((item) => item.id === id);
  if (!field) throw new BadRequestException(missing);
  const problem = field.result?.problem;
  if (problem) throw new BadRequestException(`${field.name}: ${problem}`);
  return field;
}

/** What an element calculates with, and how its results are shown. */
function numberOf(cells: TableSql, { calculation, fieldId }: Calculated): Numbers {
  if (calculation === 'count') return { number: sql`1` };
  const missing = 'Choose a number field';
  const field = fieldOf(cells, fieldId, missing);
  if (valueTypeOf(field) !== 'NUMBER') throw new BadRequestException(missing);
  return { number: cells.value(field), options: numberOptionsOf(field) };
}

const calculations: Record<
  Calculation,
  (number: RawBuilder<unknown>) => RawBuilder<string | null>
> = {
  count: () => sql`count(*)`,
  sum: (number) => sql`coalesce(sum(${number}), 0)`,
  average: (number) => sql`avg(${number})`,
  min: (number) => sql`min(${number})`,
  max: (number) => sql`max(${number})`,
};

/** The database has no limit for sums, but JSON does. */
function toNumber(value: string | null): number | null {
  if (value === null) return null;
  const number = Number(value);
  if (Number.isFinite(number)) return number;
  throw new BadRequestException('These numbers are too large to add up');
}

const LABEL_LENGTH = 100;

/** What records are grouped by, and which groups come first. */
function grouping(cells: TableSql, field: Field, interval: DateInterval): Grouping {
  const type = valueTypeOf(field);
  const value = cells.value(field);
  switch (type) {
    case 'DATE':
    case 'DATETIME': {
      const time = type === 'DATE' ? sql`${value}::timestamp` : sql`${value} at time zone 'UTC'`;
      return {
        key: sql`to_char(date_trunc(${sql.lit(interval)}, ${time}), 'YYYY-MM-DD')`,
        // The latest ones matter most when there are too many.
        order: sql`key desc`,
      };
    }
    case 'SELECT': {
      const ids = field.choices.map(({ id }) => id);
      return { key: value, order: sql`array_position(${ids}::text[], key) nulls last` };
    }
    case 'NUMBER':
      return { key: cells.cell(field), order: sql`key nulls last` };
    case 'CHECKBOX':
      return { key: value, order: sql`key desc` };
    default:
      if (!canSort(field)) throw new BadRequestException(`${field.name} cannot be grouped`);
      return {
        key: sql`left(${cells.text(field)}, ${sql.lit(LABEL_LENGTH)})`,
        order: sql`value desc nulls last`,
      };
  }
}

/** Null for the group of empty cells. */
function labelOf(field: Field, key: unknown): string | null {
  const type = valueTypeOf(field);
  if (type === 'CHECKBOX') return key ? 'Checked' : 'Not checked';
  if (type !== 'NUMBER' && type !== 'SELECT') return key as string | null;
  return showCell(field, key as CellValue) || null;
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
