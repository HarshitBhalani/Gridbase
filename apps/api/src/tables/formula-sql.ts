import {
  MAX_TEXT_LENGTH,
  splitDateFormat,
  type DatePart,
  type FormulaNode,
  type ResultType,
} from '@gridbase/shared';
import { sql, type RawBuilder } from 'kysely';

type Sql = RawBuilder<unknown>;
type Call = Extract<FormulaNode, { kind: 'call' }>;

/**
 * Turns a formula into an expression that never fails, whatever is in the cells: one error would
 * make the whole table unreadable. Postgres works out constant parts before it looks at any CASE,
 * so every part has to be safe by itself.
 */
export function compileFormula(
  node: FormulaNode,
  fieldSql: (fieldId: string) => Sql,
  recordId: Sql,
): Sql {
  return new Compiler(fieldSql, recordId).result(node);
}

const types: Record<ResultType, Sql> = {
  TEXT: sql`text`,
  NUMBER: sql`numeric`,
  DATE: sql`date`,
  DATETIME: sql`timestamptz`,
  CHECKBOX: sql`boolean`,
};

/** Just above the largest number that fits into a double precision column. */
const TOO_LARGE = sql`1.7976931348623158e308`;
const MAX_DIGITS = sql.lit(323);
/** As many digits after the point as other computed numbers have in a text. */
const TEXT_DIGITS = sql.lit(12);
const MAX_INT = 2_147_483_647;
const MAX_TEXT = sql.lit(MAX_TEXT_LENGTH);
/** Looking for a very long text in another one can take seconds. */
const MAX_SEARCH = sql.lit(1000);
/** Longer texts do not work in an address anyway. */
const MAX_ENCODED = sql.lit(10_000);
const SPACES = sql.lit(' \t\r\n\u00a0');

/** The years 1 to 9999, in seconds. */
const FIRST_MOMENT = sql`-62135596800.000001`;
const LAST_MOMENT = sql`253402300799.9995`;

/** With optional separators, as in 1,00,000.50. Only the digits that a cast understands. */
const NUMBER = sql.lit(
  '^[ \\t\\r\\n]*([+-]?(?:(?:[0-9]{1,3}(?:,[0-9]{2,3})*,[0-9]{3}|[0-9]+)(?:\\.[0-9]*)?|\\.[0-9]+)(?:[eE][+-]?[0-9]{1,3})?)[ \\t\\r\\n]*$',
);
/** Only days that exist, because a cast fails for all others. */
const DATE = sql.lit(
  '^[ \\t\\r\\n]*((?!0000)(?:[0-9]{4}-(?:(?:0[13578]|1[02])-(?:0[1-9]|[12][0-9]|3[01])|(?:0[469]|11)-(?:0[1-9]|[12][0-9]|30)|02-(?:0[1-9]|1[0-9]|2[0-8]))|(?:[0-9]{2}(?:0[48]|[2468][048]|[13579][26])|(?:[02468][048]|[13579][26])00)-02-29))(?=$|[ T])',
);

const secondsPer: Record<string, number> = {
  minutes: 60,
  hours: 3600,
  days: 86_400,
  weeks: 604_800,
};

const patterns: Record<DatePart, string> = {
  YYYY: 'YYYY',
  YY: 'YY',
  MMMM: 'FMMonth',
  MMM: 'Mon',
  MM: 'MM',
  M: 'FMMM',
  dddd: 'FMDay',
  ddd: 'Dy',
  DD: 'DD',
  D: 'FMDD',
  HH: 'HH24',
  H: 'FMHH24',
  hh: 'HH12',
  h: 'FMHH12',
  mm: 'MI',
  m: 'FMMI',
  ss: 'SS',
  A: 'AM',
  a: 'am',
};

const list = (parts: Sql[]) => sql.join(parts, sql`, `);

/** Null unless the number lies between the two others. Mentions it only once. */
const between = (number: Sql, low: Sql, high: Sql) =>
  sql`nullif(nullif(least(greatest(${number}, ${low}), ${high}), ${high}), ${low})`;
const inRange = (number: Sql) =>
  between(sql`round(${number}, ${MAX_DIGITS})`, sql`-${TOO_LARGE}`, TOO_LARGE);
/** Keeps a number short enough to go on with. What is too large, or null, cannot be calculated. */
const bounded = (number: Sql) => sql`coalesce(trim_scale(${inRange(number)}), 'NaN')`;
const orEmpty = (text: Sql) => sql`nullif(${text}, '')`;
const cut = (text: Sql) => sql`left(${text}, ${MAX_TEXT})`;

const isNumber = (node: FormulaNode): node is Extract<FormulaNode, { kind: 'value' }> =>
  node.kind === 'value' && typeof node.value === 'number';

/** The values that a sum or product starts from. */
const leavesOf = (node: FormulaNode): FormulaNode[] =>
  node.kind === 'call' && ['+', '*', '-'].includes(node.name)
    ? node.args.flatMap(leavesOf)
    : [node];

/** Whether a number can be empty. One that cannot be calculated is not empty. */
function canBeEmpty(node: FormulaNode): boolean {
  if (node.kind !== 'call') return !isNumber(node);
  switch (node.name) {
    case '+':
    case '*':
      return node.args.every(canBeEmpty);
    case 'SUM':
    case 'AVERAGE':
    case 'MIN':
    case 'MAX':
      return !node.args.some(isNumber);
    case 'IF':
    case 'SWITCH':
      return resultsOf(node).some(canBeEmpty);
    case '/':
    case 'LEN':
    case 'FIND':
      return false;
    default:
      return ['-', 'ROUND', 'FLOOR', 'CEILING', 'ABS', 'SQRT', 'POWER', 'MOD', 'VALUE'].includes(
        node.name,
      );
  }
}

const resultsOf = ({ name, args }: Call) =>
  name === 'IF'
    ? args.slice(1)
    : args.filter((_, index) => index > 0 && (index % 2 === 0 || index === args.length - 1));

/**
 * Inside of a formula, a number that is null is an empty one, which counts as 0 in calculations.
 * NaN is one that cannot be calculated, and so is everything that is calculated with it.
 */
class Compiler {
  /** Nested calls that were worked out before, see `once`. */
  private readonly names = new Map<FormulaNode, Sql>();
  private rows = 0;

  constructor(
    private readonly fieldSql: (fieldId: string) => Sql,
    private readonly recordId: Sql,
  ) {}

  result(node: FormulaNode): Sql {
    if (node.type === 'NUMBER') return sql`trim_scale(${inRange(this.value(node))})`;
    return node.type === 'TEXT' ? cut(this.value(node)) : this.value(node);
  }

  private value(node: FormulaNode): Sql {
    const name = this.names.get(node);
    if (name) return name;
    if (node.kind === 'call') return this.call(node);
    if (node.kind === 'value') return sql`${node.value}::${types[node.type as ResultType]}`;
    const field = this.fieldSql(node.fieldId);
    if (node.type === 'TEXT') return orEmpty(field);
    return node.type === 'CHECKBOX' ? sql`coalesce(${field}, false)` : field;
  }

  private values(nodes: FormulaNode[]): Sql {
    return list(nodes.map((node) => this.value(node)));
  }

  /**
   * Works out nested calls first, so that `use` can mention them more than once. Otherwise the
   * query would double with every level. Without "offset 0" Postgres would do just that.
   */
  private once(nodes: FormulaNode[], use: () => Sql): Sql {
    const calls = nodes.filter((node) => node.kind === 'call' && !this.names.has(node));
    if (calls.length === 0) return use();
    const row = `v${this.rows++}`;
    const columns = calls.map((node, index) => sql`${this.value(node)} as ${sql.id(`c${index}`)}`);
    calls.forEach((node, index) => this.names.set(node, sql.id(row, `c${index}`)));
    const result = sql`(select ${use()} from (select ${list(columns)} offset 0) as ${sql.id(row)})`;
    for (const node of calls) this.names.delete(node);
    return result;
  }

  private call(node: Call): Sql {
    const { name, args } = node;
    const [first, second, third] = args as [FormulaNode, FormulaNode, FormulaNode];
    switch (name) {
      case 'IF':
        return sql`case when ${this.value(first)} then ${this.value(second)}
          else ${this.value(third)} end`;
      case 'SWITCH':
        return this.once([first], () => {
          const cases = resultsOf(node)
            .slice(0, -1)
            .map((result, index) => {
              const match = args[index * 2 + 1]!;
              return sql`when ${this.equal(first, match)} then ${this.value(result)}`;
            });
          return sql`case ${sql.join(cases, sql` `)} else ${this.value(args.at(-1)!)} end`;
        });
      case 'AND':
      case 'OR': {
        const word = name === 'AND' ? sql` and ` : sql` or `;
        return sql`(${sql.join(
          args.map((arg) => this.value(arg)),
          word,
        )})`;
      }
      case 'NOT':
        return sql`(not ${this.value(first)})`;
      case '=':
        return this.equal(first, second);
      case '!=':
        return sql`(not ${this.equal(first, second)})`;
      case '<':
      case '<=':
      case '>':
      case '>=': {
        const symbol = sql.raw(name);
        if (first.type !== 'NUMBER') {
          return sql`((${this.value(first)} ${symbol} ${this.value(second)}) is true)`;
        }
        const compare = () => sql`${this.amount(first)} ${symbol} ${this.amount(second)}`;
        // Two empty cells are neither smaller nor larger, so only these two need a closer look.
        const result = name.endsWith('=') ? this.unlessEmpty(args, compare) : compare();
        return sql`((${result}) is true)`;
      }
      case '+':
      case '*':
      case '-':
        return this.unlessEmpty(args, () => this.orZero(node));
      case '&':
        return orEmpty(cut(sql`concat(${this.values(args)})`));
      case 'RECORD_ID':
        return this.recordId;
      case 'TODAY':
        return sql`(now() at time zone 'UTC')::date`;
      case 'NOW':
        return sql`now()`;
      case 'DATETIME':
        return sql`(${this.value(first)}::timestamp at time zone 'UTC')`;
      default:
        return node.type === 'NUMBER' ? this.number(node) : this.textOrDate(node);
    }
  }

  private equal(a: FormulaNode, b: FormulaNode): Sql {
    if (a.type === 'CHECKBOX') return sql`(${this.value(a)} = ${this.value(b)})`;
    if (a.type !== 'NUMBER') {
      return sql`(${this.value(a)} is not distinct from ${this.value(b)})`;
    }
    const isBlank = (node: FormulaNode) => node.kind === 'value' && node.value === null;
    if (isBlank(b)) return sql`(${this.known(a)} is null)`;
    if (isBlank(a)) return sql`(${this.known(b)} is null)`;
    return sql`((${this.amount(a)} = ${this.amount(b)}) is true)`;
  }

  /** A number to calculate with. */
  private orZero(node: FormulaNode): Sql {
    if (node.kind === 'call' && !this.names.has(node)) {
      const args = () => node.args.map((arg) => this.orZero(arg));
      if (node.name === '+') return sql`(${sql.join(args(), sql` + `)})`;
      if (node.name === '-') return sql`(- ${args()[0]})`;
      if (node.name === '*') return args().reduce((a, b) => bounded(sql`${a} * ${b}`));
    }
    return canBeEmpty(node) ? sql`coalesce(${this.value(node)}, 0)` : this.value(node);
  }

  /** A number for something else than a calculation: null if it is empty or cannot be calculated. */
  private known(node: FormulaNode): Sql {
    return node.kind === 'call' ? sql`nullif(${this.value(node)}, 'NaN')` : this.value(node);
  }

  /** The same, but 0 if it is empty. */
  private amount(node: FormulaNode): Sql {
    return node.kind === 'call' ? sql`nullif(${this.orZero(node)}, 'NaN')` : this.orZero(node);
  }

  /** A whole number that fits a Postgres function. */
  private int(node: FormulaNode, low: number): Sql {
    if (isNumber(node)) {
      const number = Math.min(Math.max(Math.trunc(Number(node.value)), low), MAX_INT - 1);
      return sql`${number}::int`;
    }
    const max = sql.lit(MAX_INT);
    const number = sql`coalesce(trunc(${this.amount(node)}), 'Infinity')`;
    return sql`nullif(least(greatest(${number}, ${sql.lit(low)}), ${max}), ${max})::int`;
  }

  /** The result is empty if all numbers that go into it are. */
  private unlessEmpty(nodes: FormulaNode[], calculate: () => Sql): Sql {
    const leaves = nodes.flatMap(leavesOf);
    if (!leaves.every(canBeEmpty)) return calculate();
    return this.once(
      leaves,
      () => sql`case when coalesce(${this.values(leaves)}) is not null then ${calculate()} end`,
    );
  }

  private number({ name, args, type }: Call): Sql {
    const [first, second, third] = args as [FormulaNode, FormulaNode, FormulaNode];
    switch (name) {
      case '/':
        return bounded(sql`${this.orZero(first)} / nullif(${this.orZero(second)}, 0)`);
      case 'SUM':
      case 'AVERAGE':
        return this.once(args, () => {
          const numbers = args.map((arg) => this.known(arg));
          const sum = sql.join(
            numbers.map((number) => sql`coalesce(${number}, 0)`),
            sql` + `,
          );
          const count = sql`nullif(num_nonnulls(${list(numbers)}), 0)`;
          return name === 'SUM'
            ? sql`case when ${count} is not null then ${sum} end`
            : sql`((${sum}) / ${count})`;
        });
      case 'MIN':
      case 'MAX':
        return this.extreme(name, args, type as ResultType);
      case 'ROUND':
        return sql`round(${this.value(first)}, ${second ? this.int(second, -400) : sql`0`})`;
      case 'FLOOR':
        return sql`floor(${this.value(first)})`;
      case 'CEILING':
        return sql`ceil(${this.value(first)})`;
      case 'ABS':
        return sql`abs(${this.value(first)})`;
      case 'SQRT':
        return this.once([first], () => {
          const number = this.value(first);
          return sql`case when ${number} >= 0 then sqrt(${number})
            when ${number} < 0 then 'NaN' end`;
        });
      case 'MOD':
        return this.once(args, () => {
          const divisor = sql`nullif(${this.orZero(second)}, 0)`;
          // With the sign of the divisor, as in spreadsheets.
          return sql`case when ${this.value(first)} is not null then
            ${bounded(sql`mod(mod(${this.value(first)}, ${divisor}) + ${divisor}, ${divisor})`)} end`;
        });
      case 'POWER':
        return this.once(args, () => {
          const base = this.value(first);
          const exponent = this.orZero(second);
          const size = sql`${exponent} * log(abs(nullif(${base}, 0)))`;
          return sql`case when ${base} is null then null
            when 'NaN' in (${base}, ${exponent}) then 'NaN'
            when ${base} = 0 then case when ${exponent} > 0 then 0
              when ${exponent} = 0 then 1 else 'NaN'::numeric end
            when ${base} < 0 and ${exponent} <> trunc(${exponent}) then 'NaN'
            when ${size} > 309 then 'NaN'
            when ${size} < -${MAX_DIGITS} then 0
            else ${bounded(sql`power(${base}, ${exponent})`)} end`;
        });
      case 'VALUE':
        return this.once([first], () => {
          const text = this.value(first);
          const digits = sql`replace(substring(${text} from ${NUMBER}), ',', '')`;
          return sql`case when length(${text}) <= 300 then ${bounded(sql`${digits}::numeric`)}
            when ${text} is not null then 'NaN' end`;
        });
      case 'LEN':
        return sql`coalesce(length(${this.value(first)}), 0)::numeric`;
      case 'FIND':
        return this.once(
          [first],
          () => sql`coalesce(strpos(${this.value(second)}, ${this.search(first)}), 0)::numeric`,
        );
      case 'DATEDIFF':
        return this.difference(first, second, String((third as { value: unknown }).value));
      default: {
        const part = name === 'WEEKDAY' ? 'isodow' : name.toLowerCase();
        return sql`coalesce(extract(${sql.raw(part)} from ${this.utc(first)}), 'NaN')`;
      }
    }
  }

  private textOrDate(node: Call): Sql {
    const { name, args, type } = node;
    const [first, second, third] = args as [FormulaNode, FormulaNode, FormulaNode];
    const text = () => this.value(first);
    switch (name) {
      case 'TEXT':
        return this.asText(first);
      case 'LOWER':
        return sql`lower(${text()})`;
      case 'UPPER':
        return sql`upper(${text()})`;
      case 'TRIM':
        return orEmpty(sql`btrim(${text()}, ${SPACES})`);
      case 'LEFT':
        return orEmpty(sql`left(${text()}, ${this.int(second, 0)})`);
      case 'RIGHT':
        return orEmpty(sql`right(${text()}, ${this.int(second, 0)})`);
      case 'MID': {
        const count = third ? sql`, ${this.int(third, 0)}` : sql``;
        return orEmpty(sql`substr(${text()}, ${this.int(second, 1)}${count})`);
      }
      case 'REPLACE':
        return this.replace(first, second, third);
      case 'CONTAINS':
        return this.once(
          [second],
          () => sql`(coalesce(strpos(lower(${text()}), lower(${this.search(second)})), 0) > 0)`,
        );
      case 'ENCODEURL':
        return sql`(select string_agg(
          case when m.part[1] ~ '^[A-Za-z0-9_.~-]' then m.part[1] else regexp_replace(
            upper(encode(convert_to(m.part[1], 'UTF8'), 'hex')), '(..)', '%\\1', 'g') end,
          '' order by m.n)
          from regexp_matches(left(${text()}, ${MAX_ENCODED}),
            '([A-Za-z0-9_.~-]+|[^A-Za-z0-9_.~-]+)', 'g') with ordinality as m(part, n))`;
      case 'FORMATDATE': {
        const format = splitDateFormat(String((second as { value: unknown }).value));
        const pattern = (format as Exclude<typeof format, string>).map((piece) =>
          'part' in piece
            ? patterns[piece.part]
            : `"${piece.text.replaceAll(/["\\]/g, String.raw`\$&`)}"`,
        );
        return orEmpty(sql`to_char(${this.utc(first)}, ${pattern.join('')}::text)`);
      }
      case 'DATE':
        return this.date(args);
      case 'DATEADD':
        return this.move(node);
      case 'MIN':
      case 'MAX':
        return this.extreme(name, args, type as ResultType);
      default:
        throw new Error(`Unknown function in a formula: ${name}`);
    }
  }

  private extreme(name: string, args: FormulaNode[], type: ResultType): Sql {
    const values = args.map((arg) => (type === 'NUMBER' ? this.known(arg) : this.value(arg)));
    return name === 'MIN' ? sql`least(${list(values)})` : sql`greatest(${list(values)})`;
  }

  private asText(node: FormulaNode): Sql {
    switch (node.type) {
      case 'NUMBER':
        return sql`trim_scale(round(${this.known(node)}, ${TEXT_DIGITS}))::text`;
      case 'DATE':
        return sql`to_char(${this.utc(node)}, 'YYYY-MM-DD')`;
      case 'DATETIME':
        return sql`to_char(${this.utc(node)}, 'YYYY-MM-DD HH24:MI')`;
      default:
        return sql`upper(${this.value(node)}::text)`;
    }
  }

  private search(node: FormulaNode): Sql {
    const text = this.value(node);
    return sql`case when length(${text}) <= ${MAX_SEARCH} then ${text} end`;
  }

  /** Joins no more pieces than fit into the result, which could be gigantic otherwise. */
  private replace(text: FormulaNode, search: FormulaNode, replacement: FormulaNode): Sql {
    return this.once([search, replacement], () => {
      const by = sql`coalesce(${this.value(replacement)}, '')`;
      const pieces = sql`string_to_array(${this.value(text)}, coalesce(${this.search(search)}, ''))`;
      const count = sql`coalesce(${MAX_TEXT} / nullif(length(${by}), 0) + 2, 1000000)`;
      return orEmpty(cut(sql`array_to_string((${pieces})[:${count}], ${by})`));
    });
  }

  /** A date as a timestamp without a zone. */
  private utc(node: FormulaNode): Sql {
    return node.type === 'DATE'
      ? sql`(${this.value(node)})::timestamp`
      : sql`(${this.value(node)} at time zone 'UTC')`;
  }

  /** Turns seconds since 1970 into a date. Null outside of the years 1 to 9999. */
  private moment(seconds: Sql, type: Call['type']): Sql {
    const time = sql`to_timestamp(${between(seconds, FIRST_MOMENT, LAST_MOMENT)}::float8)`;
    return type === 'DATE' ? sql`(${time} at time zone 'UTC')::date` : time;
  }

  private date([first, month, day]: FormulaNode[]): Sql {
    if (!month || !day) {
      return first!.type === 'TEXT'
        ? sql`substring(${this.value(first!)} from ${DATE})::date`
        : sql`${this.utc(first!)}::date`;
    }
    // Months and days beyond the end go on in the next year or month.
    const months = sql`trunc(${this.amount(first!)}) * 12 + trunc(${this.amount(month)}) - 13`;
    const start = sql`date '0001-01-01' + make_interval(
      months => ${between(months, sql`-1`, sql`119988`)}::int)`;
    const days = sql`(trunc(${this.amount(day)}) - 1) * 86400`;
    return this.moment(sql`extract(epoch from ${start}) + ${days}`, 'DATE');
  }

  private move({ args, type }: Call): Sql {
    const [date, count, unit] = args as [FormulaNode, FormulaNode, { value: string }];
    const seconds = secondsPer[unit.value];
    if (seconds) {
      const added =
        type === 'DATE'
          ? sql`trunc(${this.amount(count)} * ${sql.lit(seconds / 86_400)}) * 86400`
          : sql`${this.amount(count)} * ${sql.lit(seconds)}`;
      return this.moment(sql`extract(epoch from ${this.utc(date)}) + ${added}`, type);
    }
    return this.once([date, count], () => {
      const start = this.utc(date);
      const months = sql`trunc(${this.amount(count)} * ${sql.lit(unit.value === 'years' ? 12 : 1)})`;
      const safe = sql`${between(months, sql`-120000`, sql`120000`)}::int`;
      const moved = sql`case when extract(year from ${start}) * 12
        + extract(month from ${start}) + ${months} between 13 and 120000
        then ${start} + make_interval(months => ${safe}) end`;
      return type === 'DATE' ? sql`(${moved})::date` : sql`((${moved}) at time zone 'UTC')`;
    });
  }

  /** Whole units only. What is left over does not count. */
  private difference(from: FormulaNode, to: FormulaNode, unit: string): Sql {
    const seconds = secondsPer[unit];
    if (seconds) {
      const [start, end] = [from, to].map((date) => sql`extract(epoch from ${this.utc(date)})`);
      return sql`coalesce(trunc((${end} - ${start}) / ${sql.lit(seconds)}), 'NaN')`;
    }
    return this.once([from, to], () => {
      const age = sql`age(${this.utc(to)}, ${this.utc(from)})`;
      const years = sql`extract(year from ${age})`;
      return unit === 'years'
        ? sql`coalesce(${years}, 'NaN')`
        : sql`coalesce(${years} * 12 + extract(month from ${age}), 'NaN')`;
    });
  }
}
