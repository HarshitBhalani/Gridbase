import {
  AUTOMATION_RUNS_PER_DAY,
  RECORDS_PER_RUN,
  type AutomationEvent,
  type AutomationSettings,
  type Field,
} from '@gridbase/shared';
import { BadRequestException, Injectable } from '@nestjs/common';
import { sql, type Transaction } from 'kysely';
import { newId } from '../common/id.js';
import { DATA_SCHEMA, type DataDatabase } from './data-tables.js';
import { matching } from './record-query.js';

interface Automation {
  id: string;
  settings: AutomationSettings;
}

/** What happened to a record. `fieldIds` are those that changed. */
interface RecordEvent {
  id: string;
  fieldIds?: string[];
}

/** Tells the part that runs automations when there is something to do. */
@Injectable()
export class RecordEvents {
  private listener = () => {};

  onQueued(listener: () => void) {
    this.listener = listener;
  }

  announce() {
    this.listener();
  }
}

/**
 * Notes down which automations have to run, in the transaction that changes the records: either
 * both are saved or neither is.
 */
export class EventQueue {
  /** Whether anything was added. Only another transaction can see it, once this one is done. */
  used = false;
  private readonly found = new Map<AutomationEvent, Promise<Automation[]>>();

  constructor(
    private readonly db: Transaction<DataDatabase>,
    private readonly tableId: string,
    private readonly fields: Field[],
  ) {}

  async isWatched(event: AutomationEvent): Promise<boolean> {
    return (await this.automations(event)).length > 0;
  }

  async add(event: AutomationEvent, records: RecordEvent[]): Promise<void> {
    if (records.length === 0) return;
    for (const automation of await this.automations(event)) await this.queue(automation, records);
  }

  private automations(event: AutomationEvent): Promise<Automation[]> {
    let found = this.found.get(event);
    if (!found) {
      found = sql<Automation>`
        select id, settings from public.automation
        where "tableId" = ${this.tableId} and enabled and settings->>'event' = ${event}
        order by id`
        .execute(this.db)
        .then(({ rows }) => rows);
      this.found.set(event, found);
    }
    return found;
  }

  private async queue({ id, settings }: Automation, records: RecordEvent[]) {
    const { event, fieldIds } = settings;
    const watched = new Set(fieldIds);
    const ids = records
      .filter((record) => {
        if (event !== 'changed') return true;
        return watched.size === 0
          ? record.fieldIds?.length
          : record.fieldIds?.some((fieldId) => watched.has(fieldId));
      })
      .map((record) => record.id);
    if (ids.length === 0) return;

    let matches: string[];
    try {
      matches = await this.matches(ids, settings);
    } catch (error) {
      // A field of the conditions was deleted. That must not keep anyone from saving records.
      if (!(error instanceof BadRequestException)) throw error;
      await this.insert(id, event, [ids], `The conditions do not work: ${error.message}`);
      return;
    }
    const runs: string[][] = [];
    for (let start = 0; start < matches.length; start += RECORDS_PER_RUN) {
      runs.push(matches.slice(start, start + RECORDS_PER_RUN));
    }
    await this.insert(id, event, runs);
  }

  private async matches(ids: string[], { filter }: AutomationSettings): Promise<string[]> {
    if (!filter?.conditions.length) return ids;
    const { rows } = await sql<{ id: string }>`
      select id from ${sql.id(DATA_SCHEMA, this.tableId)}
      where id = any(${ids}::text[]) and ${matching(this.fields, { filter })}
      order by seq`.execute(this.db);
    return rows.map(({ id }) => id);
  }

  private async insert(
    automationId: string,
    event: AutomationEvent,
    runs: string[][],
    problem: string | null = null,
  ) {
    for (const recordIds of runs) {
      const { numAffectedRows } = await sql`
        insert into public.automation_run
          (id, "automationId", event, "recordIds", problem, status, "nextAttemptAt")
        select ${newId('run')}, ${automationId}, ${event}, ${recordIds}::text[], ${problem},
          ${problem === null ? 'WAITING' : 'FAILED'}::public."RunStatus",
          ${problem === null ? sql`now()` : sql`null`}
        where (
          select count(*) from public.automation_run
          where "automationId" = ${automationId} and "createdAt" > now() - interval '1 day'
        ) < ${AUTOMATION_RUNS_PER_DAY}`.execute(this.db);
      if (!numAffectedRows) return;
      this.used = true;
    }
  }
}
