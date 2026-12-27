import { parseText } from './cell-text.js';
import { blankField, valueTypeOf, type Field, type ResultType } from './fields.js';
import { FORMULA_FUNCTIONS, splitDateFormat } from './formula-functions.js';
import { findFormulaField, showFormula, unescapeName } from './formula-text.js';

export { FORMULA_FUNCTIONS, splitDateFormat } from './formula-functions.js';
export type { DatePart, FormulaFunction } from './formula-functions.js';
export {
  findFormulaField,
  formulaReference,
  formulaReferences,
  showFormula,
  storeFormula,
} from './formula-text.js';

/** A formula that was understood, as a tree. Operators are calls, too: "a + b" calls "+". */
export type FormulaNode =
  | { kind: 'value'; type: ResultType | 'BLANK'; value: string | number | boolean | null }
  | { kind: 'field'; type: ResultType; fieldId: string }
  | { kind: 'call'; type: ResultType | 'BLANK'; name: string; args: FormulaNode[] };

export type ParsedFormula =
  | { ok: true; node: FormulaNode; type: ResultType; fieldIds: string[] }
  /** `at` is the position in the text where the problem starts. */
  | { ok: false; message: string; at: number };

/** A field that a formula can use. `type` is undefined for fields that hold nothing to work with. */
export interface FormulaField {
  id: string;
  name: string;
  type: ResultType | undefined;
}

/** Choices, records, people, files and lists are text in a formula: their names. */
export function formulaFields(fields: Field[]): FormulaField[] {
  return fields.map((field) => ({ id: field.id, name: field.name, type: typeInFormula(field) }));
}

function typeInFormula(field: Field): ResultType | undefined {
  const type = valueTypeOf(field);
  switch (type) {
    case 'NUMBER':
    case 'DATE':
    case 'DATETIME':
    case 'CHECKBOX':
      return type;
    case 'BUTTON':
      return undefined;
    default:
      return 'TEXT';
  }
}

const MAX_VALUES = 200;
const MAX_DEPTH = 40;
/** Postgres functions take no more than this. */
const MAX_ARGUMENTS = 100;

const DATE_UNITS = ['minutes', 'hours', 'days', 'weeks', 'months', 'years'];
const HELP = new Map(
  FORMULA_FUNCTIONS.flatMap(({ functions }) => functions).map((f) => [f.name, f]),
);
/** What functions give back, unless it is a number or depends on what they get. */
const RESULTS: Record<string, ResultType> = {
  AND: 'CHECKBOX',
  OR: 'CHECKBOX',
  NOT: 'CHECKBOX',
  CONTAINS: 'CHECKBOX',
  CONCAT: 'TEXT',
  TEXT: 'TEXT',
  LOWER: 'TEXT',
  UPPER: 'TEXT',
  TRIM: 'TEXT',
  LEFT: 'TEXT',
  RIGHT: 'TEXT',
  MID: 'TEXT',
  REPLACE: 'TEXT',
  ENCODEURL: 'TEXT',
  FORMATDATE: 'TEXT',
  RECORD_ID: 'TEXT',
  TODAY: 'DATE',
  NOW: 'DATETIME',
};
/** What functions need, by what the values are called in the help. All others are numbers. */
const NEEDED: Record<string, ResultType> = {
  condition: 'CHECKBOX',
  text: 'TEXT',
  search: 'TEXT',
  replacement: 'TEXT',
  date: 'DATE',
};

/** Understands a formula and checks that all types fit together. */
export function parseFormula(text: string, fields: FormulaField[]): ParsedFormula {
  try {
    return new Parser(text, fields).parse();
  } catch (error) {
    if (error instanceof Problem) return { ok: false, message: error.message, at: error.at };
    throw error;
  }
}

class Problem extends Error {
  constructor(
    message: string,
    readonly at: number,
  ) {
    super(message);
  }
}

interface Token {
  kind: 'number' | 'text' | 'field' | 'word' | 'symbol' | 'end';
  text: string;
  at: number;
  end: number;
}

const TOKEN =
  /(?<number>(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)|"(?<double>(?:[^"\\]|\\[^])*)"|'(?<single>(?:[^'\\]|\\[^])*)'|\{(?<field>(?:[^}\\]|\\[^])*)\}|(?<word>[a-z_]\w*)|(?<foreign>==|&&|\|\||\^|%|!(?!=))|(?<symbol><=|>=|<>|!=|[-+*/&=<>(),;])/iy;
/** What people write who know other languages. */
const FOREIGN: Record<string, string> = {
  '==': '=',
  '&&': 'AND(…)',
  '||': 'OR(…)',
  '^': 'POWER(…)',
  '%': 'MOD(…)',
  '!': 'NOT(…)',
};
const UNCLOSED: Record<string, string> = {
  '"': 'A closing quote is missing',
  "'": 'A closing quote is missing',
  '{': 'A closing brace is missing',
  '“': 'Put text in straight quotes: "…"',
  '”': 'Put text in straight quotes: "…"',
  '‘': 'Put text in straight quotes: "…"',
  '’': 'Put text in straight quotes: "…"',
};
const ESCAPES: Record<string, string> = { n: '\n', t: '\t', '"': '"', "'": "'", '\\': '\\' };
const unquote = (text: string) =>
  text.replaceAll(/\\([^])/g, (typed, character: string) => ESCAPES[character] ?? typed);

function tokenize(text: string): Token[] {
  const strange = text.search(/[\0\p{Cs}]/u);
  if (strange >= 0) throw new Problem('This character does not work in a formula', strange);
  const tokens: Token[] = [];
  let at = 0;
  for (;;) {
    at += /^\s*/.exec(text.slice(at))![0].length;
    if (at === text.length) return [...tokens, { kind: 'end', text: '', at, end: at }];
    TOKEN.lastIndex = at;
    const match = TOKEN.exec(text);
    if (!match) {
      const character = String.fromCodePoint(text.codePointAt(at)!);
      throw new Problem(UNCLOSED[character] ?? `“${character}” does not belong here`, at);
    }
    const { number, double, single, field, word, foreign, symbol } = match.groups!;
    if (foreign) throw new Problem(`Use ${FOREIGN[foreign]} instead of ${foreign}`, at);
    const end = TOKEN.lastIndex;
    const add = (kind: Token['kind'], content: string) =>
      tokens.push({ kind, text: content, at, end });
    if (number !== undefined) add('number', number);
    else if (field !== undefined) add('field', unescapeName(field));
    else if (word !== undefined) add('word', word);
    else if (symbol !== undefined) add('symbol', symbol);
    else add('text', unquote(double ?? single!));
    at = end;
  }
}

/** A value of the formula, and where it stands in the text. */
interface Part {
  node: FormulaNode;
  at: number;
  end: number;
}

/** From those that are worked out last to those that come first. */
const OPERATORS = [['=', '!=', '<>', '<', '<=', '>', '>='], ['&'], ['+', '-'], ['*', '/']];

const constant = (type: ResultType, value: string | number | boolean): FormulaNode => ({
  kind: 'value',
  type,
  value,
});
const BLANK: FormulaNode = { kind: 'value', type: 'BLANK', value: null };
/** Nothing, where a value of this type is needed. */
const nothing = (type: ResultType): FormulaNode => ({
  kind: 'value',
  type,
  value: type === 'CHECKBOX' ? false : null,
});
const call = (name: string, type: ResultType, args: FormulaNode[]): FormulaNode => ({
  kind: 'call',
  type,
  name,
  args,
});
const isDate = ({ node }: Part) => node.type === 'DATE' || node.type === 'DATETIME';

/** A text such as "2026-12-31" is a date where one is needed. */
function withDate(part: Part): Part {
  const { node } = part;
  if (node.kind !== 'value' || typeof node.value !== 'string') return part;
  const date = parseText(blankField('DATE'), node.value);
  return typeof date === 'string' ? { ...part, node: constant('DATE', date) } : part;
}

class Parser {
  private readonly tokens: Token[];
  private readonly fieldIds = new Set<string>();
  private index = 0;
  private depth = 0;
  private values = 0;

  constructor(
    private readonly text: string,
    private readonly fields: FormulaField[],
  ) {
    this.tokens = tokenize(text);
  }

  parse(): ParsedFormula {
    if (this.tokens.length === 1) throw new Problem('Enter a formula', 0);
    if (this.isNext('=')) throw new Problem('Leave out the = at the start', this.next.at);
    const whole = this.expression();
    if (this.next.kind !== 'end') throw this.unexpected();
    const type = whole.node.type === 'BLANK' ? 'TEXT' : whole.node.type;
    return { ok: true, node: this.fit(whole, type), type, fieldIds: [...this.fieldIds] };
  }

  private get next(): Token {
    return this.tokens[this.index]!;
  }

  private isNext(...symbols: string[]) {
    return this.next.kind === 'symbol' && symbols.includes(this.next.text);
  }

  private skip(...symbols: string[]) {
    const found = this.isNext(...symbols);
    if (found) this.index++;
    return found;
  }

  private nested<T>(run: () => T): T {
    if (++this.depth > MAX_DEPTH) {
      throw new Problem('This formula is nested too deeply', this.next.at);
    }
    const result = run();
    this.depth--;
    return result;
  }

  private expression(level = 0): Part {
    const operators = OPERATORS[level];
    if (!operators) return this.signed();
    let left = this.expression(level + 1);
    while (this.isNext(...operators)) {
      const operator = this.next.text;
      this.index++;
      const right = this.expression(level + 1);
      left = { node: this.operate(operator, left, right), at: left.at, end: right.end };
    }
    return left;
  }

  private signed(): Part {
    const { at } = this.next;
    if (!this.skip('-')) return this.value();
    const part = this.nested(() => this.signed());
    return { node: this.negate(part), at, end: part.end };
  }

  private value(): Part {
    const token = this.next;
    const { kind, text, at, end } = token;
    if (++this.values > MAX_VALUES) throw new Problem('This formula is too long', at);
    if (kind === 'end') {
      throw new Problem(`Something is missing after “${this.tokens[this.index - 1]!.text}”`, at);
    }
    this.index++;
    switch (kind) {
      case 'number': {
        const number = Number(text);
        if (!Number.isFinite(number)) throw new Problem('This number is too large', at);
        return { node: constant('NUMBER', number), at, end };
      }
      case 'text':
        return { node: text ? constant('TEXT', text) : BLANK, at, end };
      case 'field':
        return { node: this.field(token), at, end };
      case 'word':
        return this.word(token);
      default: {
        if (text !== '(') throw new Problem(`Something is missing before “${text}”`, at);
        const { node } = this.nested(() => this.expression());
        return { node, at, end: this.close(token) };
      }
    }
  }

  private field({ text, at }: Token): FormulaNode {
    if (!text) throw new Problem('Write the name of a field in the braces', at);
    const field = findFormulaField(this.fields, text);
    if (!field) {
      const gone = /^fld_[0-9a-z]{16}$/.test(text);
      throw new Problem(
        gone ? 'This field does not exist any more' : `There is no field “${text}”`,
        at,
      );
    }
    if (!field.type) throw new Problem(`“${field.name}” cannot be used in a formula`, at);
    this.fieldIds.add(field.id);
    return { kind: 'field', type: field.type, fieldId: field.id };
  }

  private word(token: Token): Part {
    const { text, at } = token;
    const name = text.toUpperCase();
    const open = this.next;
    const called = this.skip('(');
    if (name === 'TRUE' || name === 'FALSE') {
      const end = called ? this.close(open) : token.end;
      return { node: constant('CHECKBOX', name === 'TRUE'), at, end };
    }
    const help = HELP.get(name);
    if (!called) {
      const field = findFormulaField(this.fields, text);
      if (field) throw new Problem(`Put fields in braces: {${field.name}}`, at);
      if (help) throw new Problem(`Brackets are missing: ${name}(${help.args})`, at);
      throw new Problem(`“${text}” is not known. Put text in quotes and fields in braces`, at);
    }
    if (!help) throw new Problem(`There is no function “${text}”`, at);
    const args: Part[] = [];
    if (this.next.kind === 'end') this.close(open);
    if (!this.isNext(')')) {
      do args.push(this.nested(() => this.expression()));
      while (this.skip(',', ';'));
    }
    const end = this.close(open);
    this.checkCount(name, help.args, args, end - 1);
    return { node: this.call(name, help.args, args), at, end };
  }

  private close(open: Token): number {
    const { kind, end } = this.next;
    if (kind === 'end') throw new Problem('A closing bracket is missing', open.at);
    if (!this.skip(')')) throw this.unexpected();
    return end;
  }

  private unexpected(): Problem {
    const { kind, text, at } = this.next;
    if (kind === 'word' && /^(and|or)$/i.test(text)) {
      const name = text.toUpperCase();
      return new Problem(`Write ${name}(first, second) instead of first ${name} second`, at);
    }
    if (kind !== 'symbol') return new Problem('An operator such as + or & is missing here', at);
    return new Problem(
      text === ')' ? 'This closing bracket has no opening one' : `“${text}” does not belong here`,
      at,
    );
  }

  private checkCount(name: string, usage: string, args: Part[], end: number) {
    // DATE also takes a single value.
    if (name === 'DATE' && args.length === 1) return;
    const names = usage ? usage.split(', ') : [];
    const min = names.filter((arg) => arg !== '…' && !arg.startsWith('[')).length;
    const max = names.includes('…') ? MAX_ARGUMENTS : names.length;
    if (args.length < min) throw new Problem(`A value is missing: ${name}(${usage})`, end);
    if (args.length > max) {
      throw new Problem(`There are too many values: ${name}(${usage})`, args[max]!.at);
    }
  }

  private call(name: string, usage: string, args: Part[]): FormulaNode {
    const [first, second, third] = args as [Part, Part, Part];
    switch (name) {
      case 'BLANK':
        return BLANK;
      case 'IF': {
        const { type, nodes } = this.alike(args.slice(1), name, 'DATETIME');
        if (type === 'BLANK') return BLANK;
        return call(name, type, [
          this.fit(first, 'CHECKBOX'),
          nodes[0]!,
          nodes[1] ?? nothing(type),
        ]);
      }
      case 'SWITCH':
        return this.switch(args);
      case 'MIN':
      case 'MAX': {
        const { type, nodes } = this.comparable(args, name, 'DATETIME');
        return call(name, type, nodes);
      }
      case 'CONCAT':
        return call('&', 'TEXT', this.fitAll(args, 'TEXT'));
      case 'TEXT':
        return this.fit(first, 'TEXT');
      case 'VALUE':
        if (first.node.type === 'NUMBER') return first.node;
        if (first.node.type !== 'TEXT' && first.node.type !== 'BLANK') {
          throw this.misfit(first, name, 'text');
        }
        return call(name, 'NUMBER', [this.fit(first, 'TEXT')]);
      case 'DATE':
        if (args.length > 1) return call(name, 'DATE', this.numbers(args, name));
        if (withDate(first).node.type === 'TEXT' && first.node.kind !== 'value') {
          return call(name, 'DATE', [first.node]);
        }
        return this.fit(this.date(first, name), 'DATE');
      case 'DATEADD': {
        const unit = this.unit(third, name);
        const date = this.date(first, name);
        const isTime = date.node.type === 'DATETIME' || unit === 'minutes' || unit === 'hours';
        const type = isTime ? 'DATETIME' : 'DATE';
        const [count] = this.numbers([second], name);
        return call(name, type, [this.fit(date, type), count!, constant('TEXT', unit)]);
      }
      case 'DATEDIFF': {
        const unit = this.unit(third, name);
        const dates = [this.date(first, name), this.date(second, name)];
        const byTime = unit === 'minutes' || unit === 'hours';
        const isDay = !byTime && dates.some(({ node }) => node.type === 'DATE');
        const nodes = this.fitAll(dates, isDay ? 'DATE' : 'DATETIME');
        return call(name, 'NUMBER', [...nodes, constant('TEXT', unit)]);
      }
      case 'HOUR':
      case 'MINUTE':
        if (this.date(first, name).node.type === 'DATE') {
          throw this.misfit(first, name, 'a date with a time');
        }
        return call(name, 'NUMBER', [this.fit(first, 'DATETIME')]);
      case 'FORMATDATE': {
        const { node } = second;
        if (node.kind !== 'value' || typeof node.value !== 'string') {
          throw new Problem('Write the format in quotes, such as "YYYY-MM"', second.at);
        }
        const parts = splitDateFormat(node.value);
        if (typeof parts === 'string') {
          const message = `FORMATDATE does not know “${parts}”. Put text in square brackets`;
          throw new Problem(message, second.at);
        }
        return call(name, 'TEXT', [this.date(first, name).node, node]);
      }
      default: {
        const names = usage.replaceAll(/[[\]]/g, '').split(', ');
        const several = names.includes('…');
        const nodes = args.map((arg, index) => {
          const needed = NEEDED[names[several ? 0 : index]!];
          if (needed === 'DATE') return this.date(arg, name).node;
          return needed ? this.fit(arg, needed) : this.numbers([arg], name, several)[0]!;
        });
        return call(name, RESULTS[name] ?? 'NUMBER', nodes);
      }
    }
  }

  private switch([value, ...rest]: Part[]): FormulaNode {
    const otherwise = rest.length % 2 ? rest.pop() : undefined;
    const matches = rest.filter((_, index) => index % 2 === 0);
    const results = rest.filter((_, index) => index % 2 === 1);
    const same = this.alike([value!, ...matches], 'SWITCH', 'DATE');
    const { type, nodes } = this.alike(
      otherwise ? [...results, otherwise] : results,
      'SWITCH',
      'DATETIME',
    );
    if (type === 'BLANK') return BLANK;
    const [compared, ...wanted] = same.nodes.map((node) =>
      node.type === 'BLANK' ? nothing('TEXT') : node,
    );
    const pairs = wanted.flatMap((match, index) => [match, nodes[index]!]);
    const last = otherwise ? nodes.at(-1)! : nothing(type);
    return call('SWITCH', type, [compared!, ...pairs, last]);
  }

  private operate(operator: string, left: Part, right: Part): FormulaNode {
    switch (operator) {
      case '&':
        return this.chain('&', 'TEXT', this.fitAll([left, right], 'TEXT'));
      case '=':
      case '!=':
      case '<>': {
        const { type, nodes } = this.alike([left, right], operator, 'DATE');
        const name = operator === '=' ? '=' : '!=';
        return type === 'BLANK'
          ? constant('CHECKBOX', name === '=')
          : call(name, 'CHECKBOX', nodes);
      }
      case '<':
      case '<=':
      case '>':
      case '>=':
        return call(operator, 'CHECKBOX', this.comparable([left, right], operator, 'DATE').nodes);
      case '+':
      case '-': {
        if (isDate(left) && isDate(right)) {
          const message =
            operator === '-'
              ? 'Use DATEDIFF(from, to, "days") to count the days between two dates'
              : 'Two dates cannot be added';
          throw new Problem(message, right.at);
        }
        const days = (date: Part, count: FormulaNode) =>
          call('DATEADD', date.node.type as ResultType, [
            date.node,
            count,
            constant('TEXT', 'days'),
          ]);
        if (operator === '+' && isDate(right)) {
          return days(right, this.numbers([left], operator, true)[0]!);
        }
        const added =
          operator === '-' ? this.negate(right) : this.numbers([right], operator, true)[0]!;
        if (isDate(left)) return days(left, added);
        return this.chain('+', 'NUMBER', [this.numbers([left], operator, true)[0]!, added]);
      }
      default: {
        const nodes = this.numbers([left, right], operator, true);
        return operator === '*' ? this.chain('*', 'NUMBER', nodes) : call('/', 'NUMBER', nodes);
      }
    }
  }

  /** "a + b + c" is one call with three values. */
  private chain(name: string, type: ResultType, [left, right]: FormulaNode[]): FormulaNode {
    const isLonger =
      left!.kind === 'call' && left!.name === name && left!.args.length < MAX_ARGUMENTS;
    return call(name, type, isLonger ? [...left!.args, right!] : [left!, right!]);
  }

  private negate(part: Part): FormulaNode {
    const [node] = this.numbers([part], '-', true);
    return node!.kind === 'value' && typeof node!.value === 'number'
      ? constant('NUMBER', -node!.value)
      : call('-', 'NUMBER', [node!]);
  }

  private fitAll(parts: Part[], type: ResultType) {
    return parts.map((part) => this.fit(part, type));
  }

  /** Turns a value into another type, which must be one that this works for. */
  private fit({ node }: { node: FormulaNode }, type: ResultType): FormulaNode {
    if (node.type === type) return node;
    if (node.type === 'BLANK') return nothing(type);
    if (type !== 'CHECKBOX') return call(type, type, [node]);
    // As a condition, a value stands for whether there is something.
    const zero = node.type === 'NUMBER' ? constant('NUMBER', 0) : nothing(node.type);
    return call('!=', type, [node, zero]);
  }

  private numbers(parts: Part[], user: string, several = false): FormulaNode[] {
    return parts.map((part) => {
      const { type } = part.node;
      if (type === 'NUMBER' || type === 'BLANK') return this.fit(part, 'NUMBER');
      const hint = user === '+' && type === 'TEXT' ? '. Use & to join text' : '';
      throw this.misfit(part, user, several ? 'numbers' : 'a number', hint);
    });
  }

  private date(part: Part, user: string): Part {
    const found = withDate(part);
    if (isDate(found)) return found;
    if (part.node.type === 'BLANK') return { ...part, node: nothing('DATE') };
    const hint = part.node.kind === 'value' ? '. Write dates like "2026-12-31"' : '';
    throw this.misfit(part, user, 'a date', hint);
  }

  private unit({ node, at }: Part, user: string): string {
    const typed = node.kind === 'value' && node.type === 'TEXT' ? String(node.value) : '';
    const unit = typed.trim().toLowerCase().replace(/s?$/, 's');
    if (DATE_UNITS.includes(unit)) return unit;
    const units = DATE_UNITS.map((name) => `"${name}"`).join(', ');
    throw new Problem(`${user} needs one of these units: ${units}`, at);
  }

  /** Numbers or dates, of one type. */
  private comparable(parts: Part[], user: string, mixed: 'DATE' | 'DATETIME') {
    const wrong = parts.find(
      (part) => !isDate(withDate(part)) && !['NUMBER', 'BLANK'].includes(part.node.type),
    );
    if (wrong) throw this.misfit(wrong, user, 'numbers or dates');
    const { type, nodes } = this.alike(parts.map(withDate), user, mixed);
    return type === 'BLANK'
      ? { type: 'NUMBER' as const, nodes: this.fitAll(parts, 'NUMBER') }
      : { type, nodes };
  }

  /** Gives values the same type. `mixed` is the one for dates with and without a time. */
  private alike(parts: Part[], user: string, mixed: 'DATE' | 'DATETIME') {
    const found = parts.some(isDate) ? parts.map(withDate) : parts;
    const [first, ...others] = found.filter(({ node }) => node.type !== 'BLANK');
    if (!first) return { type: 'BLANK' as const, nodes: found.map(({ node }) => node) };
    const other = others.find(
      (part) => part.node.type !== first.node.type && !(isDate(part) && isDate(first)),
    );
    if (other) {
      const kinds = [first, other].map((part) => `${this.shown(part)} is ${kindOf(part)}`);
      throw new Problem(
        `${user} needs values of the same kind, but ${kinds.join(' and ')}`,
        other.at,
      );
    }
    const isMixed = others.some(({ node }) => node.type !== first.node.type);
    const type = isMixed ? mixed : (first.node.type as ResultType);
    return { type, nodes: this.fitAll(found, type) };
  }

  private misfit(part: Part, user: string, needed: string, hint = ''): Problem {
    const message = `${user} needs ${needed}, but ${this.shown(part)} is ${kindOf(part)}${hint}`;
    return new Problem(message, part.at);
  }

  private shown({ node, at, end }: Part): string {
    if (node.kind === 'field') {
      return `“${this.fields.find(({ id }) => id === node.fieldId)!.name}”`;
    }
    const text = showFormula(this.text.slice(at, end), this.fields);
    return text.length > 40 ? `${text.slice(0, 40).replace(/\p{Cs}$/u, '')}…` : text;
  }
}

function kindOf({ node }: Part): string {
  switch (node.type) {
    case 'NUMBER':
      return 'a number';
    case 'DATE':
      return 'a date';
    case 'DATETIME':
      return 'a date with a time';
    case 'CHECKBOX':
      return node.kind === 'field' ? 'a checkbox' : 'true or false';
    default:
      return 'text';
  }
}
