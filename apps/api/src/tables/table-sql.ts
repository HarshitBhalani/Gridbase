import {
  formulaFields,
  formulaReferences,
  LINKS_PER_CELL,
  parseFormula,
  RESULT_TYPES,
  valueTypeOf,
  type Field,
  type FieldOptions,
  type FieldResult,
  type FieldType,
  type FormulaNode,
  type ResultType,
} from '@gridbase/shared';
import { sql, type Kysely, type RawBuilder, type SqlBool } from 'kysely';
import { setImmediate } from 'node:timers/promises';
import { DATA_SCHEMA, linkTable, type DataDatabase } from './data-tables.js';
import { compileFormula } from './formula-sql.js';

type Sql = RawBuilder<unknown>;
type SqlText = RawBuilder<string | null>;
type Condition = RawBuilder<SqlBool>;

export type FieldRow = Omit<Field, 'result'> & { tableId: string };

const readFields = (tables: RawBuilder<unknown>) => sql<FieldRow>`
  select f.id, f."tableId", f.name, f.type::text, f.width, f.choices, f.options
  from public.field f join public."table" t on t.id = f."tableId"
  where f."deletedAt" is null and t."deletedAt" is null and ${tables}
  order by f.position, f.id`;

/**
 * The fields of a table and of all tables that its links lead to, however far away. What is in the
 * trash is left out.
 */
export const fieldRows = (tableId: string) =>
  readFields(sql`t.id in (
    with recursive reached(id) as (
      select ${tableId}::text
      union
      select link.options ->> 'tableId' from reached
      join public.field link on link."tableId" = reached.id
      where link.type = 'LINK' and link."deletedAt" is null
    )
    select id from reached
  )`);

export async function loadTable(db: Kysely<DataDatabase>, tableId: string): Promise<TableSql> {
  const { rows } = await fieldRows(tableId).execute(db);
  return new TableSql(tableId, rows);
}

/** Like `loadTable` for all tables of a base, which reads the fields only once. */
export async function* loadTables(db: Kysely<DataDatabase>, baseId: string, tableIds: string[]) {
  const { rows } = await readFields(sql`t."baseId" = ${baseId}`).execute(db);
  const byTable = new Map<string, FieldRow[]>();
  for (const row of rows) addTo(byTable, row.tableId, row);
  for (const id of tableIds) {
    const reached = new Set([id]);
    // A set also goes through what is added on the way.
    for (const other of reached) {
      for (const { type, options } of byTable.get(other) ?? []) {
        if (type === 'LINK') reached.add(options.tableId!);
      }
    }
    yield new TableSql(
      id,
      [...reached].flatMap((other) => byTable.get(other) ?? []),
    );
    // Other requests get their turn too.
    await setImmediate();
  }
}

/** Where a field is read: the alias of its record, and the fields that led there. */
interface Place {
  row: string;
  path: readonly string[];
}

interface Inspected {
  result?: FieldResult;
  formula?: { node: FormulaNode; fieldIds: string[] };
  /** How many subqueries it takes, including those of the fields that it builds on. */
  weight: number;
  /** How long its SQL gets, counted in parts of formulas, including those that it builds on. */
  size: number;
}

/** What a field, and all fields of a table together, may take. */
const FIELD_LIMITS = { weight: 100, size: 1000 };
const TABLE_LIMITS = { weight: 1000, size: 10_000 };
const TOO_MUCH = 'It builds on too many or too long calculations';
const CIRCLE = 'The fields it builds on lead in a circle';
/** Names of records, and texts in lookups, are cut after this many characters. */
const MAX_NAME = 200;
const MAX_ENTRY = 1000;
/** Results of calculations are compared and shown as text with this many digits after the point. */
export const COMPARED_DIGITS = 12;

/**
 * Knows how each field of a table is read in SQL. Lookups, rollups and formulas are never stored:
 * they are worked out while reading, so they are always right and can be filtered and sorted by.
 * The expressions belong into queries that select from the data table under its own name.
 */
export class TableSql {
  /** In their order. LINK fields are missing while the table they lead to is in the trash. */
  readonly fields: Field[];
  private readonly byId = new Map<string, Field>();
  private readonly byTable = new Map<string, Field[]>();
  private readonly tableOf = new Map<string, string>();
  private readonly inspected = new Map<string, Inspected>();
  /** LINK fields that show no names, because that would take too much work. */
  private readonly nameless = new Set<string>();

  constructor(
    readonly tableId: string,
    rows: FieldRow[],
  ) {
    const ids = new Set(rows.map(({ id }) => id));
    for (const { tableId: owner, ...field } of rows) {
      if (field.type === 'LINK' && !ids.has(field.options.inverseId!)) continue;
      this.byId.set(field.id, field);
      this.tableOf.set(field.id, owner);
      addTo(this.byTable, owner, field);
    }
    this.fields = this.byTable.get(tableId) ?? [];
    const total = { weight: 0, size: 0 };
    for (const field of this.fields) {
      const { weight, size } = this.inspect(field);
      total.weight += weight;
      total.size += size;
      if (!isOver(total, TABLE_LIMITS)) continue;
      if (field.result) field.result = { ...field.result, problem: TOO_MUCH };
      else if (field.type === 'LINK') this.nameless.add(field.id);
    }
  }

  /**
   * The value of a cell as it is given to people and programs, see CellValue. A few short formulas
   * can make very long texts and lists, which are cut to about `room` characters.
   */
  cell(field: Field, room?: number): Sql {
    return this.cellAt(field, this.here, room);
  }

  /** How long the SQL of these fields gets, see `Inspected`. */
  sizeOf(fields: Field[]): number {
    return fields.reduce(
      (sum, { id, result }) => sum + (result?.problem ? 0 : this.inspected.get(id)!.size),
      0,
    );
  }

  /**
   * What a cell is compared by: NUMBER as numeric, DATE as date, DATETIME as timestamptz, CHECKBOX
   * as boolean, SELECT as the ID of the choice, and everything else as text.
   */
  value(field: Field): Sql {
    return this.valueAt(field, this.here);
  }

  /** The text of a cell, to search in and to label things with. Null when it is empty. */
  text(field: Field): SqlText {
    return this.textAt(field, this.here);
  }

  isEmpty(field: Field): Condition {
    switch (field.type) {
      case 'LINK':
        return sql`not exists (select from ${this.linked(field, inside(this.here, field)).from})`;
      case 'MULTISELECT':
      case 'FILES':
        return sql`${this.cell(field)} is null`;
      default:
        return sql`${this.value(field)} is null`;
    }
  }

  /** Whether a cell leads to this record or person. */
  pointsTo(field: Field, id: string): Condition {
    if (field.type !== 'LINK') return sql`${sql.id(this.tableId, personColumn(field))} = ${id}`;
    const { from, other } = this.linked(field, inside(this.here, field));
    return sql`exists (select from ${from} and ${other} = ${id})`;
  }

  private get here(): Place {
    return { row: this.tableId, path: [] };
  }

  private cellAt(field: Field, at: Place, room?: number): Sql {
    if (isBroken(field, at)) return sql`null::text`;
    switch (field.type) {
      case 'LINK':
        return this.collect(field, field, at, asList, (there) => {
          const name = this.nameAt(field, there);
          return sql`jsonb_build_object('id', ${sql.id(there.row, 'id')}, 'name', ${name})`;
        });
      case 'LOOKUP':
        return this.collect(
          field,
          this.linkOf(field),
          at,
          asList,
          (there) => sql`to_jsonb(${shown(field.result!.type, this.entryAt(field, there))})`,
          room,
        );
      case 'USER':
      case 'CREATED_BY':
      case 'UPDATED_BY':
        return sql`(select jsonb_build_object('id', p.id, 'name', p.name)
          from ${people(field)} as p where p.id = ${sql.id(at.row, personColumn(field))})`;
      case 'AUTONUMBER':
        return sql`${sql.id(at.row, 'seq')}::double precision`;
      case 'DATE':
      case 'DATETIME':
      case 'CREATED_AT':
      case 'UPDATED_AT':
      case 'ROLLUP':
        return shown(valueTypeOf(field) as ResultType, this.valueAt(field, at));
      case 'FORMULA': {
        const type = valueTypeOf(field) as ResultType;
        const value = shown(type, this.valueAt(field, at));
        return type === 'TEXT' && room ? sql`left(${value}, ${sql.lit(room)})` : value;
      }
      case 'BUTTON': {
        const address = this.textAt(field, at);
        // Half an address leads somewhere else.
        return room
          ? sql`(select x.a from (select ${address} as a offset 0) as x
              where length(x.a) <= ${sql.lit(room)})`
          : address;
      }
      default:
        return sql.id(at.row, field.id);
    }
  }

  private valueAt(field: Field, at: Place): Sql {
    const type = valueTypeOf(field);
    if (isBroken(field, at)) return sql`null::${sql.raw(isResult(type) ? pgTypes[type] : 'text')}`;
    switch (field.type) {
      case 'TEXT':
      case 'DATE':
      case 'DATETIME':
      case 'CHECKBOX':
      case 'SELECT':
        return sql.id(at.row, field.id);
      case 'NUMBER':
        // By way of text, because a direct cast keeps 15 digits only.
        return sql`${sql.id(at.row, field.id)}::text::numeric`;
      case 'AUTONUMBER':
        return sql`${sql.id(at.row, 'seq')}::numeric`;
      case 'CREATED_AT':
        return sql.id(at.row, 'created_at');
      case 'UPDATED_AT':
        return sql.id(at.row, 'updated_at');
      case 'FORMULA': {
        const result = this.formulaAt(field, at);
        if (type === 'TEXT') return sql`nullif(${result}, '')`;
        return type === 'CHECKBOX' ? sql`coalesce(${result}, false)` : result;
      }
      case 'ROLLUP':
        return this.rollupAt(field, at);
      default:
        return this.textAt(field, at);
    }
  }

  private textAt(field: Field, at: Place): SqlText {
    if (isBroken(field, at)) return sql`null::text`;
    const column = sql.id(at.row, field.id);
    switch (field.type) {
      case 'NUMBER':
        return sql`${column}::text`;
      case 'SELECT':
        return sql`(${choiceNames(field)}::jsonb ->> ${column})`;
      case 'MULTISELECT':
        return sql`(select string_agg(${choiceNames(field)}::jsonb ->> x.id, ', ' order by x.n)
          from unnest(${column}) with ordinality as x(id, n))`;
      case 'FILES':
        return sql`(select string_agg(x.file ->> 'name', ', ' order by x.n)
          from jsonb_array_elements(${column}) with ordinality as x(file, n))`;
      case 'USER':
      case 'CREATED_BY':
      case 'UPDATED_BY':
        return sql`(select p.name from ${people(field)} as p
          where p.id = ${sql.id(at.row, personColumn(field))})`;
      case 'LINK':
        return this.collect(field, field, at, asText, (there) => this.nameAt(field, there));
      case 'LOOKUP':
        return this.collect(field, this.linkOf(field), at, asText, (there) =>
          textOf(field.result!.type, this.entryAt(field, there)),
        );
      case 'BUTTON':
        // Only addresses that a browser can open without doing any harm.
        return sql`substring(${this.formulaAt(field, at)} from '(?i)^(?:https?:|mailto:|tel:).+$')`;
      default:
        return textOf(valueTypeOf(field) as ResultType, this.valueAt(field, at));
    }
  }

  /** The records that a LINK cell leads to, without those in the trash. */
  private linked(link: Field, at: Place) {
    const { name, own, other } = linkTable(link);
    const there: Place = { row: `r${at.path.length}`, path: at.path };
    const row = sql.id(there.row);
    const from = sql`${sql.id(DATA_SCHEMA, name)} as j
      join ${sql.id(DATA_SCHEMA, link.options.tableId!)} as ${row} on ${row}.id = j.${sql.id(other)}
      where j.${sql.id(own)} = ${sql.id(at.row, 'id')} and ${row}.deleted_at is null`;
    return { there, from, other: sql.id('j', other) };
  }

  /** Gathers something of each linked record that is shown, those linked first come first. */
  private collect<T>(
    field: Field,
    link: Field,
    at: Place,
    gather: RawBuilder<T>,
    read: (there: Place) => Sql,
    room?: number,
  ) {
    const { there, from } = this.linked(link, inside(at, field));
    const found = sql`(
      select ${read(there)} as value, j.seq from ${from}
      order by j.seq limit ${sql.lit(LINKS_PER_CELL)}
    )`;
    if (!room) return sql<T>`(select ${gather} from ${found} as l where l.value is not null)`;
    // Those that no longer fit are left out.
    return sql<T>`(select ${gather} from (
      select f.*, sum(length(f.value::text)) over (order by f.seq) as used from ${found} as f
    ) as l where l.value is not null and l.used <= ${sql.lit(room)})`;
  }

  /** Records are called by what is in the first field of their table. */
  private nameAt(link: Field, there: Place): Sql {
    const first = this.byTable.get(link.options.tableId!)?.[0];
    if (!first || this.nameless.has(link.id)) return UNNAMED;
    const text = sql`left(${this.textAt(first, there)}, ${sql.lit(MAX_NAME)})`;
    return sql`coalesce(nullif(${text}, ''), ${UNNAMED})`;
  }

  /** What a lookup shows of one record. */
  private entryAt({ options, result }: Field, there: Place): Sql {
    const source = this.byId.get(options.sourceId!)!;
    return result!.type === 'TEXT'
      ? sql`left(${this.textAt(source, there)}, ${sql.lit(MAX_ENTRY)})`
      : this.valueAt(source, there);
  }

  private rollupAt(field: Field, at: Place): Sql {
    const { sourceId, calculation } = field.options;
    const { there, from } = this.linked(this.linkOf(field), inside(at, field));
    const source = this.byId.get(sourceId ?? '');
    if (calculation === 'count') {
      return source
        ? sql`(select count(${this.textAt(source, there)})::numeric from ${from})`
        : sql`(select count(*)::numeric from ${from})`;
    }
    const value = this.valueAt(source!, there);
    switch (calculation) {
      case 'average':
        return sql`(select avg(${value}) from ${from})`;
      case 'min':
        return sql`(select min(${value}) from ${from})`;
      case 'max':
        return sql`(select max(${value}) from ${from})`;
      default:
        return sql`(select coalesce(sum(${value}), 0) from ${from})`;
    }
  }

  private formulaAt(field: Field, at: Place): Sql {
    const { node, fieldIds } = this.inspected.get(field.id)!.formula!;
    const used = fieldIds.map((id) => this.byId.get(id)!);
    const within = inside(at, field);
    const read = (input: Field) =>
      isResult(valueTypeOf(input)) ? this.valueAt(input, within) : this.textAt(input, within);
    if (used.every(({ type }) => PLAIN.has(type))) {
      return compileFormula(node, (id) => read(this.byId.get(id)!), sql.id(at.row, 'id'));
    }
    // Everything it needs is worked out once, however often the formula uses it. Without
    // "offset 0" Postgres would undo that.
    const row = `f${within.path.length}`;
    const inputs = used.map((input) => sql`${read(input)} as ${sql.id(input.id)}`);
    const result = compileFormula(node, (id) => sql.id(row, id), sql.id(row, 'id'));
    return sql`(select ${result} from (
      select ${sql.join([sql.id(at.row, 'id'), ...inputs])} offset 0
    ) as ${sql.id(row)})`;
  }

  private linkOf(field: Field): Field {
    return this.byId.get(field.options.linkId!)!;
  }

  /** Finds out what a field comes out as, after those that it builds on. */
  private inspect(field: Field): Inspected {
    const known = this.inspected.get(field.id);
    if (known) return known;
    // Whoever meets this field again until it is done has gone in a circle.
    this.inspected.set(field.id, { ...broken(CIRCLE), weight: 1, size: 1 });
    let found = this.look(field);
    if (isOver(found, FIELD_LIMITS) && found.result) found = broken(TOO_MUCH);
    this.inspected.set(field.id, found);
    if (found.result) field.result = found.result;
    return found;
  }

  private look(field: Field): Inspected {
    switch (field.type) {
      case 'LINK': {
        const first = this.byTable.get(field.options.tableId!)?.[0];
        return plus(ONE, first && this.inspect(first));
      }
      case 'USER':
      case 'CREATED_BY':
      case 'UPDATED_BY':
        return ONE;
      case 'FORMULA':
      case 'BUTTON':
        return this.lookIntoFormula(field);
      case 'LOOKUP':
      case 'ROLLUP':
        return this.lookThroughLink(field);
      default:
        // The names of all choices are part of the SQL.
        return { weight: 0, size: 1 + field.choices.length / 20 };
    }
  }

  private lookIntoFormula(field: Field): Inspected {
    const text = field.options.formula!;
    const named = new Set(formulaReferences(text));
    const siblings = this.byTable.get(this.tableOf.get(field.id)!)!;
    const used = siblings.filter(({ id }) => named.delete(id));
    if ([...named].some((name) => name.startsWith('fld_'))) {
      return broken('A field that it uses was deleted');
    }
    const problem = this.problemOf(used);
    if (problem) return broken(problem);
    const parsed = parseFormula(text, formulaFields(used));
    if (!parsed.ok) return broken(parsed.message);
    if (field.type === 'BUTTON' && parsed.type !== 'TEXT') {
      return broken('The formula of a button has to give an address');
    }
    return {
      result: { type: parsed.type, options: numberOptions(field.options) },
      formula: { node: parsed.node, fieldIds: parsed.fieldIds },
      ...used.reduce((sum, { id }) => plus(sum, this.inspected.get(id)), {
        weight: 1,
        size: partsOf(parsed.node),
      }),
    };
  }

  private lookThroughLink({ id, type, options }: Field): Inspected {
    const link = this.byId.get(options.linkId!);
    if (link?.type !== 'LINK' || this.tableOf.get(link.id) !== this.tableOf.get(id)) {
      return broken('The field with the linked records was deleted');
    }
    const source = this.byId.get(options.sourceId ?? '');
    if (options.sourceId && (!source || this.tableOf.get(source.id) !== link.options.tableId)) {
      return broken('The field that it reads was deleted');
    }
    const problem = this.problemOf(source ? [source] : []);
    if (problem) return broken(problem);
    const cost = plus(ONE, source && this.inspected.get(source.id));
    const own = numberOptions(options);

    if (options.calculation === 'count') {
      return { result: { type: 'NUMBER', options: own }, ...cost };
    }
    const kind = valueTypeOf(source!);
    const result = isResult(kind) ? kind : 'TEXT';
    const format = Object.keys(own).length > 0 ? own : numbersOf(source!);
    if (type === 'LOOKUP') {
      return kind === 'BUTTON'
        ? broken('Buttons cannot be looked up')
        : { result: { type: result, options: format }, ...cost };
    }
    const extreme = options.calculation === 'min' || options.calculation === 'max';
    if (result === 'NUMBER' || (extreme && (result === 'DATE' || result === 'DATETIME'))) {
      return { result: { type: result, options: format }, ...cost };
    }
    const needed = extreme ? 'numbers or dates' : 'numbers';
    return broken(`The calculation needs ${needed}, and "${source!.name}" has none`);
  }

  /** Why something that builds on these fields cannot work. */
  private problemOf(fields: Field[]): string | undefined {
    for (const field of fields) {
      const problem = this.inspect(field).result?.problem;
      if (problem) return problem === CIRCLE ? CIRCLE : `The field "${field.name}" does not work`;
    }
    return undefined;
  }
}

const UNNAMED = sql.lit('Unnamed record');
const asList = sql<unknown>`jsonb_agg(l.value order by l.seq)`;
const asText = sql<string | null>`string_agg(l.value, ', ' order by l.seq)`;
/** These are read straight from their column. */
const PLAIN = new Set<FieldType>(['TEXT', 'NUMBER', 'DATE', 'DATETIME', 'CHECKBOX']);
const pgTypes: Record<ResultType, string> = {
  TEXT: 'text',
  NUMBER: 'numeric',
  DATE: 'date',
  DATETIME: 'timestamptz',
  CHECKBOX: 'boolean',
};

const isResult = (type: string): type is ResultType =>
  (RESULT_TYPES as readonly string[]).includes(type);

const inside = ({ row, path }: Place, field: Field): Place => ({ row, path: [...path, field.id] });

/** Also stops where the names of records lead in a circle. */
const isBroken = (field: Field, at: Place) =>
  field.result?.problem !== undefined || at.path.includes(field.id);

const broken = (problem: string): Inspected => ({
  result: { type: 'TEXT', options: {}, problem },
  weight: 0,
  size: 0,
});

type Cost = Pick<Inspected, 'weight' | 'size'>;
const ONE: Cost = { weight: 1, size: 1 };
const plus = (cost: Cost, other: Cost = { weight: 0, size: 0 }): Cost => ({
  weight: cost.weight + other.weight,
  size: cost.size + other.size,
});
const isOver = (cost: Cost, limits: Cost) => cost.weight > limits.weight || cost.size > limits.size;

function addTo<T>(groups: Map<string, T[]>, key: string, item: T) {
  const group = groups.get(key);
  if (group) group.push(item);
  else groups.set(key, [item]);
}

const partsOf = (node: FormulaNode): number =>
  node.kind === 'call' ? node.args.reduce((sum, part) => sum + partsOf(part), 1) : 1;

const numberOptions = ({ format, decimals, currency, max }: FieldOptions) =>
  JSON.parse(JSON.stringify({ format, decimals, currency, max })) as FieldResult['options'];
const numbersOf = ({ options, result }: Field) => result?.options ?? numberOptions(options);

const choiceNames = ({ choices }: Field) =>
  JSON.stringify(Object.fromEntries(choices.map(({ id, name }) => [id, name])));

const personColumn = ({ id, type }: Field) =>
  type === 'CREATED_BY' ? 'created_by' : type === 'UPDATED_BY' ? 'updated_by' : id;
const people = ({ type }: Field) =>
  type === 'USER' ? sql.id('public', 'user') : sql.id(DATA_SCHEMA, 'actor');

/** Turns a value that is compared into the one that is shown. */
function shown(type: ResultType, value: Sql): Sql {
  switch (type) {
    case 'NUMBER':
      // Casting a number that is too large or too small for this type would be an error.
      return sql`(select case when abs(x.n) < 1e-300 then 0
        when abs(x.n) < 1e300 then x.n::double precision end
        from (select ${value} as n offset 0) as x)`;
    case 'DATE':
      return sql`to_char(${value}, 'YYYY-MM-DD')`;
    case 'DATETIME':
      return sql`to_char(${value} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;
    default:
      return value;
  }
}

function textOf(type: ResultType, value: Sql): SqlText {
  switch (type) {
    case 'NUMBER':
      return sql`trim_scale(round(${value}, ${sql.lit(COMPARED_DIGITS)}))::text`;
    case 'DATE':
      return sql`to_char(${value}, 'YYYY-MM-DD')`;
    case 'DATETIME':
      return sql`to_char(${value} at time zone 'UTC', 'YYYY-MM-DD HH24:MI')`;
    case 'CHECKBOX':
      return sql`upper(${value}::text)`;
    case 'TEXT':
      return value as SqlText;
  }
}
