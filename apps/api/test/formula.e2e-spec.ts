import { FORMULA_FUNCTIONS, parseFormula, type FormulaField } from '@gridbase/shared';
import { Kysely, PostgresDialect, sql } from 'kysely';
import { Pool } from 'pg';
import { compileFormula } from '../src/tables/formula-sql.js';

const pgTypes = {
  TEXT: 'text',
  NUMBER: 'numeric',
  DATE: 'date',
  DATETIME: 'timestamptz',
  CHECKBOX: 'boolean',
};
type Values = Record<string, string | boolean | null>;

const fields = (['n', 'm', 't', 's', 'd', 'e', 'w', 'x', 'c'] as const).map(
  (name): FormulaField => ({
    id: name,
    name,
    type:
      (
        {
          n: 'NUMBER',
          m: 'NUMBER',
          t: 'TEXT',
          s: 'TEXT',
          d: 'DATE',
          e: 'DATE',
          c: 'CHECKBOX',
        } as const
      )[name as 'n'] ?? 'DATETIME',
  }),
);

describe('formulas in SQL', () => {
  const db = new Kysely<object>({
    dialect: new PostgresDialect({
      pool: new Pool({
        connectionString: process.env.DATABASE_URL,
        options: '-c TimeZone=Asia/Kolkata',
      }),
    }),
  });
  afterAll(() => db.destroy());

  function compile(formula: string) {
    const parsed = parseFormula(formula, fields);
    if (!parsed.ok) throw new Error(`${formula}: ${parsed.message}`);
    return {
      ...parsed,
      sql: compileFormula(parsed.node, (id) => sql.id('r', id), sql.id('r', 'id')),
    };
  }

  /** The result as text, with the cells of one record. */
  async function run(formula: string, values: Values = {}) {
    const { sql: expression, type } = compile(formula);
    const cells = fields.map(
      ({ id, type: kind }) =>
        sql`${values[id] ?? null}::${sql.raw(pgTypes[kind!])} as ${sql.id(id)}`,
    );
    const shown =
      type === 'DATE'
        ? sql`to_char(x.v, 'YYYY-MM-DD')`
        : type === 'DATETIME'
          ? sql`to_char(x.v at time zone 'UTC', 'YYYY-MM-DD HH24:MI:SS')`
          : type === 'NUMBER'
            ? sql`x.v::float8::text`
            : sql`x.v::text`;
    const { rows } = await sql<{ result: string | null; type: string }>`
      select ${shown} as result, pg_typeof(x.v)::text as type from (
        select ${expression} as v from (
          select 'rec_1'::text as id, ${sql.join(cells)} offset 0) as r offset 0) as x`.execute(db);
    expect(rows[0]!.type).toBe(type === 'DATETIME' ? 'timestamp with time zone' : pgTypes[type]);
    return rows[0]!.result;
  }

  const day = { d: '2026-01-31', w: '2026-12-31T23:30:00Z' };
  it.each<[string, Values, string | null]>([
    ['0.1 + 0.2', {}, '0.3'],
    ['{n} * {m}', { n: '3', m: '1.5' }, '4.5'],
    ['{n} * {m}', { n: '3' }, '0'],
    ['{n} * {m}', {}, null],
    ['{n} + {m}', { m: '2' }, '2'],
    ['{n} - {m}', { m: '2' }, '-2'],
    ['({n} + {m}) * {n} - {m}', {}, null],
    ['{n} * 2 + 1', {}, '1'],
    ['{n} / {m}', { n: '1', m: '0' }, null],
    ['{n} / {m}', { n: '1' }, null],
    ['{n} / {m} - 1', { n: '1' }, null],
    ['{n} / 4', {}, '0'],
    ['IF({c}, {n} / {m}, 1) + {n}', { c: true, n: '7' }, null],
    ['IF({c}, {m}, 1) + {n}', { c: true, n: '7' }, '7'],
    ['IF({c}, {m}, 1) + {n}', { c: true }, null],
    ['{n} = 0', {}, 'true'],
    ['{n} = BLANK()', {}, 'true'],
    ['{n} = BLANK()', { n: '0' }, 'false'],
    ['{n} <= {m}', {}, 'false'],
    ['{n} <= {m}', { n: '0' }, 'true'],
    ['{n} / 0 < 5', {}, 'false'],
    ['{t} = "a"', { t: 'A' }, 'false'],
    ['{t} != {s}', {}, 'false'],
    ['{t} = BLANK()', { t: '' }, 'true'],
    ['IF({t}, "yes", "no")', {}, 'no'],
    ['AND({c}, {n} > 1)', { c: true, n: '2' }, 'true'],
    ['OR({c}, NOT({c}))', {}, 'true'],
    ['SWITCH({t}, "a", 1, BLANK(), 2, 3)', {}, '2'],
    ['SWITCH({t} & "!", "a!", 1, "b!", 2)', { t: 'b' }, '2'],
    ['SWITCH({n}, 1, "a", "z")', { n: '1' }, 'a'],
    ['SUM({n}, {m})', {}, null],
    ['SUM({n}, {m}, 1)', { n: '2' }, '3'],
    ['AVERAGE({n}, {m}, {n} * 2)', { n: '2' }, '3'],
    ['MIN({n}, {m})', { n: '2' }, '2'],
    ['MAX({d}, {e})', { d: '2026-01-01', e: '2026-02-01' }, '2026-02-01'],
    ['ROUND(2.345, 2)', {}, '2.35'],
    ['ROUND(-2.5)', {}, '-3'],
    ['ROUND(1234, -2)', {}, '1200'],
    ['FLOOR(-1.5) & CEILING(1.2) & ABS(-3)', {}, '-223'],
    ['MOD(-3, 2)', {}, '1'],
    ['MOD({n}, 0)', { n: '1' }, null],
    ['POWER(1.1, 2)', {}, '1.21'],
    ['POWER(0, 0)', {}, '1'],
    ['POWER(2, -1)', {}, '0.5'],
    ['POWER(-8, 0.5)', {}, null],
    ['POWER(0, -1)', {}, null],
    ['SQRT(9)', {}, '3'],
    ['SQRT(-1)', {}, null],
    ['VALUE(" 1,00,000.50 ")', {}, '100000.5'],
    ['VALUE({t})', { t: '1,5' }, null],
    ['VALUE({t})', { t: '५' }, null],
    ['VALUE({t}) + 1', { t: 'abc' }, null],
    ['{t} & {n} & {c} & {d}', { n: '1.50', c: true, d: '2026-01-01' }, '1.5TRUE2026-01-01'],
    ['{t} & {s}', {}, null],
    ['10 / 4 & " kg"', {}, '2.5 kg'],
    ['LEN({t})', { t: 'a😀é' }, '3'],
    ['LEN({t})', {}, '0'],
    ['UPPER(TRIM({t}))', { t: ' \n über ' }, 'ÜBER'],
    ['LEFT({t}, 2) & RIGHT({t}, 1) & MID({t}, 2, 1) & MID({t}, 3)', { t: 'abcd' }, 'abdbcd'],
    ['LEFT({t}, -1)', { t: 'abcd' }, null],
    ['LEFT({t}, {n})', { t: 'abcd', n: '-1e300' }, null],
    ['REPLACE({t}, "a", "bb")', { t: 'aXa' }, 'bbXbb'],
    ['REPLACE({t}, {s}, "x")', { t: 'abc' }, 'abc'],
    ['REPLACE({t}, "%", "")', { t: '5%\\_"\'' }, '5\\_"\''],
    ['CONTAINS({t}, "ANN")', { t: 'Hannah' }, 'true'],
    ['CONTAINS({t}, {s})', { t: 'Hannah' }, 'false'],
    ['FIND("n", {t})', { t: 'Hannah' }, '3'],
    ['ENCODEURL({t})', { t: 'a b&ü/😀%~' }, 'a%20b%26%C3%BC%2F%F0%9F%98%80%25~'],
    ['RECORD_ID()', {}, 'rec_1'],
    ['TODAY() = NOW()', {}, 'true'],
    ['DATE({w})', day, '2026-12-31'],
    ['DATE({t})', { t: '2028-02-29 10:00' }, '2028-02-29'],
    ['DATE({t})', { t: '2026-02-29' }, null],
    ['DATE({t})', { t: '0000-02-29' }, null],
    ['DATE(2026, 14, 0)', {}, '2027-01-31'],
    ['DATE(0, 1, 1)', {}, null],
    ['{d} + 1', day, '2026-02-01'],
    ['{d} + {n}', { ...day, n: '1e300' }, null],
    ['DATEADD({d}, 1, "months")', day, '2026-02-28'],
    ['DATEADD({d}, 1, "years")', {}, null],
    ['DATEADD({w}, 1.5, "hours")', day, '2027-01-01 01:00:00'],
    ['DATEADD({w}, -2, "months")', day, '2026-10-31 23:30:00'],
    ['DATEADD({d}, 1e20, "months")', day, null],
    ['DATEADD("9999-12-31", 1, "days")', {}, null],
    ['DATEADD("0001-01-01", -1, "months")', {}, null],
    ['DATEDIFF({d}, {e}, "days")', { d: '2026-01-01', e: '2026-03-01' }, '59'],
    ['DATEDIFF({d}, {w}, "months")', day, '11'],
    ['DATEDIFF({w}, {d}, "years")', { ...day, d: '2025-01-01' }, '-1'],
    ['DATEDIFF({d}, {e}, "days") * 5', { d: '2026-01-01' }, null],
    ['YEAR({w}) & MONTH({w}) & DAY({w}) & HOUR({w}) & MINUTE({w})', day, '202612312330'],
    ['WEEKDAY({d})', day, '6'],
    ['YEAR({d}) < 2020', {}, 'false'],
    [
      'FORMATDATE({w}, "dddd D MMM yyyy, hh:mm A [\\"at\\"\\\\]")',
      day,
      'Thursday 31 Dec 2026, 11:30 PM "at"\\',
    ],
    ['{w} <= {d}', { w: '2026-01-31T15:00:00Z', d: '2026-01-31' }, 'true'],
  ])('%s with %j', async (formula, values, expected) => {
    expect(await run(formula, values)).toBe(expected);
  });

  it('never fails, whatever the cells hold', async () => {
    const numbers = [
      null,
      '0',
      '-0',
      '1',
      '-1',
      '-2.5',
      '400',
      '1e308',
      '-1.7976931348623157e308',
      '1e-300',
      '5e-324',
      '1.0000000000000002',
    ];
    const long = 'é'.repeat(100_000);
    const texts = [
      null,
      '',
      ' ',
      `'"\\%_`,
      '😀',
      '1e999',
      '.',
      '+',
      '９',
      '0000-01-01',
      '2026-02-30',
      '%s\u2003',
      long,
      'a'.repeat(100_000),
      '9'.repeat(100_000),
    ];
    const days = [null, '0001-01-01', '9999-12-31', '2024-02-29'];
    const times = [
      null,
      '0001-01-01T00:00:00Z',
      '9999-12-31T23:59:59.999Z',
      '2024-02-29T12:00:00Z',
    ];
    const pick = (list: (string | null)[], index: number) => list[index % list.length]!;
    const records: Values[] = Array.from({ length: 144 }, (_, i) => ({
      n: pick(numbers, i),
      m: pick(numbers, Math.floor(i / 12)),
      t: pick(texts, i),
      s: pick(texts, Math.floor(i / 11)),
      d: pick(days, i),
      e: pick(days, Math.floor(i / 4)),
      w: pick(times, i),
      x: pick(times, Math.floor(i / 4)),
      c: i % 2 === 0,
    }));
    const units = ['minutes', 'hours', 'days', 'weeks', 'months', 'years'];
    const binary = [
      '{n} + {m}',
      '{n} - {m}',
      '{n} * {m}',
      '{n} / {m}',
      '{n} <= {m}',
      'MOD({n}, {m})',
      'POWER({n}, {m})',
      'ROUND({n}, {m})',
      'SUM({n}, {m})',
      'AVERAGE({n}, {m})',
      'DATE({n}, {m}, {n})',
      'SWITCH({n}, {m}, {n})',
    ];
    // Constants take another path: Postgres works them out before it reads a record.
    const fixed = ['0', '-1', '1e308', '-1e308', '1e-300', '1e20', '0.5'];
    const formulas = [
      ...binary,
      ...fixed.flatMap((value) =>
        binary.flatMap((f) => [f.replaceAll('{m}', value), f.replaceAll('{n}', value)]),
      ),
      ...fixed.flatMap((a) =>
        binary.map((f) => f.replaceAll('{n}', a).replaceAll('{m}', '-1e308')),
      ),
      ...units.flatMap((unit) => [
        ...['{n}', ...fixed].flatMap((n) => [
          `DATEADD({d}, ${n}, "${unit}")`,
          `DATEADD({w}, ${n}, "${unit}")`,
        ]),
        `DATEDIFF({d}, {e}, "${unit}")`,
        `DATEDIFF({w}, {x}, "${unit}")`,
      ]),
      ...['SQRT', 'FLOOR', 'CEILING', 'ABS', 'TEXT'].flatMap((f) => [`${f}({n})`, `${f}(-1e308)`]),
      ...['LEN', 'LOWER', 'UPPER', 'TRIM', 'VALUE', 'DATE', 'ENCODEURL'].map((f) => `${f}({t})`),
      ...['LEFT', 'RIGHT'].flatMap((f) => ['{n}', ...fixed].map((n) => `${f}({t}, ${n})`)),
      ...['{n}', ...fixed].map((n) => `MID({t}, ${n}, {m})`),
      '{t} & {s} & {t} & {n} & {d} & {w} & {c}',
      'REPLACE({t}, {s}, {t})',
      'REPLACE({t}, "a", {s})',
      'REPLACE({t}, "é", {t} & {s})',
      'CONTAINS({t}, {s})',
      'FIND({s}, {t})',
      '{t} = {s}',
      'FORMATDATE({w}, "dddd MMMM YY hh:mm:ss a")',
      'MAX({w}, {d})',
      '1 / ({n} * {n} * {m} * {m}) + {n} & ""',
      'POWER(POWER({n}, {m}), {n})',
      'ROUND({n}, 1 / {m}) & LEFT({t}, {n} / {m})',
    ];
    const problems: string[] = [];
    await db.connection().execute(async (one) => {
      await sql`set statement_timeout = '30s'`.execute(one);
      await sql`create temp table r (id text, n numeric, m numeric, t text, s text, d date, e date,
        w timestamptz, x timestamptz, c boolean)`.execute(one);
      for (const record of records) {
        await sql`insert into r (id, ${sql.join(fields.map(({ id }) => sql.id(id)))})
          values ('rec_1', ${sql.join(fields.map(({ id }) => record[id]))})`.execute(one);
      }
      for (const formula of formulas) {
        const { sql: expression, type } = compile(formula);
        const check =
          type === 'NUMBER'
            ? sql`x.v::float8 is null or x.v::float8 = x.v::float8`
            : type === 'TEXT'
              ? sql`x.v is null or length(x.v) between 1 and 100000`
              : type === 'CHECKBOX'
                ? sql`x.v is not null`
                : sql`x.v is null or extract(year from ${type === 'DATE' ? sql`x.v` : sql`x.v at time zone 'UTC'`}) between 1 and 9999`;
        const started = performance.now();
        const problem = await sql<{ ok: boolean }>`select bool_and(${check}) as ok
          from (select ${expression} as v from r offset 0) as x`
          .execute(one)
          .then(({ rows }) => (rows[0]!.ok ? undefined : 'wrong result'))
          .catch((error: Error) => error.message.slice(0, 200));
        if (problem) problems.push(`${formula}: ${problem}`);
        if (performance.now() - started > 10_000) problems.push(`${formula}: slow`);
      }
    });
    expect(problems).toEqual([]);
  }, 180_000);

  it('cuts long texts, also in the middle of a formula', async () => {
    const t = 'a'.repeat(100_000);
    for (const text of ['{t} & {t}', 'REPLACE({t}, "a", {t})', 'REPLACE({t}, "a", "bcd") & {t}']) {
      expect(await run(`LEN(${text})`, { t })).toBe('100000');
      expect(await run(text, { t })).toHaveLength(100_000);
    }
  });

  it('knows every function of the help', () => {
    for (const { functions } of FORMULA_FUNCTIONS) {
      for (const { example } of functions) {
        const simple = example.replaceAll(/\{[^}]*\}/g, (name) =>
          /Due|Start|End|Birthday/.test(name)
            ? '{w}'
            : name === '{Paid}'
              ? '{c}'
              : /Name|Status|name|Size|Email|Code|Phone|Notes/.test(name)
                ? '{t}'
                : '{n}',
        );
        expect(() => compile(simple)).not.toThrow();
      }
    }
  });

  it('stays small and fast when it is nested deeply', async () => {
    const nest = (start: string, wrap: (inner: string) => string, times: number) =>
      Array.from({ length: times }).reduce<string>((inner) => wrap(inner), start);
    const deep = [
      nest('{n}', (f) => `POWER(${f}, {m})`, 38),
      nest('{n}', (f) => `MOD(${f}, {m}) + {n}`, 38),
      nest('{n}', (f) => `(IF({c}, ${f}, {m}) + {n}) * {m}`, 19),
      nest('{t}', (f) => `REPLACE({t}, "a", ${f})`, 38),
      nest('{w}', (f) => `DATEADD(${f}, {n}, "months")`, 38),
      nest('{n}', (f) => `SWITCH(${f}, 1, 2, 3)`, 38),
      `{n}${' * ({n} + {m})'.repeat(65)}`,
      `{t}${' & {t}'.repeat(190)}`,
    ];
    for (const formula of deep) {
      expect(compile(formula).sql.compile(db).sql.length).toBeLessThan(100_000);
      const started = performance.now();
      await run(formula, { n: '1.5', m: '1.25', t: 'aba', w: '2026-01-31T10:00:00Z', c: true });
      expect(performance.now() - started).toBeLessThan(3000);
    }
  });
});
