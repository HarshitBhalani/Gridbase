import { LINKS_PER_CELL, type Field, type Reference, type TableRecord } from '@gridbase/shared';
import { BadRequestException } from '@nestjs/common';
import { sql, type RawBuilder, type Transaction } from 'kysely';
import { DATA_SCHEMA, linkTable, type DataDatabase } from './data-tables.js';

type Db = Transaction<DataDatabase>;

export interface LinkChange {
  id: string;
  /** The cells as they were, so that only links that people could see are removed. */
  before?: TableRecord['values'];
  after: TableRecord['values'];
}

const isLink = ({ type }: Field) => type === 'LINK';

/**
 * Lets only one request at a time change the links of these fields. It has to come before records
 * are locked, always in the same order, so that nobody waits for each other forever.
 */
export async function lockLinks(db: Db, fields: Field[]): Promise<void> {
  const names = new Set(fields.filter(isLink).map((field) => linkTable(field).name));
  for (const name of [...names].toSorted()) {
    await sql`select pg_advisory_xact_lock(hashtextextended(${name}, 0))`.execute(db);
  }
}

/** Saves the LINK cells among the given ones. `lockLinks` must have been called before. */
export async function saveLinks(db: Db, fields: Field[], changes: LinkChange[]): Promise<void> {
  for (const field of fields.filter(isLink)) {
    const changed = changes.filter(({ after }) => after[field.id] !== undefined);
    if (changed.length > 0) await saveField(db, field, changed);
  }
}

async function saveField(db: Db, field: Field, changes: LinkChange[]) {
  const idsOf = (values: TableRecord['values'] | undefined) =>
    ((values?.[field.id] ?? []) as Reference[]).map(({ id }) => id);
  const removed: Pair[] = [];
  let added: Pair[] = [];
  for (const { id: own, before, after } of changes) {
    const [old, wanted] = [new Set(idsOf(before)), new Set(idsOf(after))];
    // The database keeps them in the order in which they were linked. Those from the first one that
    // is out of place are linked again. A full cell may have more of them, which must not move up.
    const kept = [...old].filter((other) => wanted.has(other));
    const place = [...wanted].findIndex((other, index) => other !== kept[index]);
    const moved = new Set(old.size < LINKS_PER_CELL && place >= 0 ? kept.slice(place) : []);
    for (const other of old)
      if (!wanted.has(other) || moved.has(other)) removed.push({ own, other });
    for (const other of wanted) if (!old.has(other) || moved.has(other)) added.push({ own, other });
  }

  const { name, own, other } = linkTable(field);
  const links = sql.id(DATA_SCHEMA, name);
  const sides = sql`${sql.id(own)}, ${sql.id(other)}`;
  if (removed.length > 0) {
    await sql`delete from ${links} where (${sides}) in (select * from ${rows(removed)})`.execute(
      db,
    );
  }
  if (added.length === 0) return;

  await requireRecords(db, field.options.tableId!, new Set(added.map((pair) => pair.other)));
  const { rows: inverse } = await sql<{ single: boolean }>`
    select coalesce((options ->> 'single')::boolean, false) as single
    from public.field where id = ${field.options.inverseId!}`.execute(db);
  // A cell for one record leaves the record that it had, even if that is in the trash.
  if (field.options.single)
    await release(
      db,
      links,
      own,
      added.map((pair) => pair.own),
    );
  if (inverse[0]?.single) {
    added = [...new Map(added.map((pair) => [pair.other, pair])).values()];
    await release(
      db,
      links,
      other,
      added.map((pair) => pair.other),
    );
  }
  // Links beyond those that a cell shows can be there already.
  await sql`insert into ${links} (${sides})
    select x.own, x.other from ${rows(added)} with ordinality as x(own, other, n) order by x.n
    on conflict do nothing`.execute(db);
}

interface Pair {
  own: string;
  other: string;
}

const rows = (pairs: Pair[]): RawBuilder<unknown> =>
  sql`unnest(${pairs.map(({ own }) => own)}::text[], ${pairs.map(({ other }) => other)}::text[])`;

const release = (db: Db, links: RawBuilder<unknown>, side: string, ids: string[]) =>
  sql`delete from ${links} where ${sql.id(side)} = any(${ids}::text[])`.execute(db);

async function requireRecords(db: Db, tableId: string, ids: Set<string>) {
  const found = await sql<{ id: string }>`
    select id from ${sql.id(DATA_SCHEMA, tableId)}
    where id = any(${[...ids]}::text[]) and deleted_at is null`.execute(db);
  for (const { id } of found.rows) ids.delete(id);
  const [missing] = ids;
  if (missing) throw new BadRequestException(`Record not found: ${missing}`);
}
