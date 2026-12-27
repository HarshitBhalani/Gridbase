/** What people read about a function next to the editor. */
export interface FormulaFunction {
  name: string;
  /** What stands in the brackets. What can be left out is in square brackets. */
  args: string;
  description: string;
  example: string;
}

const about = (
  name: string,
  args: string,
  description: string,
  example: string,
): FormulaFunction => ({ name, args, description, example });

/** Every function that a formula can use. */
export const FORMULA_FUNCTIONS: { group: string; functions: FormulaFunction[] }[] = [
  {
    group: 'Logic',
    functions: [
      about(
        'IF',
        'condition, value, [otherwise]',
        'Gives the first value if the condition is true, and the other one if not.',
        'IF({Paid}, "Done", "Open")',
      ),
      about(
        'AND',
        'condition, …',
        'Is true if all conditions are true.',
        'AND({Price} > 100, {Paid})',
      ),
      about(
        'OR',
        'condition, …',
        'Is true if at least one condition is true.',
        'OR({Status} = "New", {Status} = "Open")',
      ),
      about('NOT', 'condition', 'Turns true into false, and false into true.', 'NOT({Paid})'),
      about(
        'SWITCH',
        'value, match, result, …, [otherwise]',
        'Gives the result that stands after the first match.',
        'SWITCH({Size}, "S", 10, "M", 12, 15)',
      ),
      about('BLANK', '', 'An empty value, to compare with or to give back.', '{Due} = BLANK()'),
    ],
  },
  {
    group: 'Numbers',
    functions: [
      about('SUM', 'number, …', 'Adds numbers and skips empty ones.', 'SUM({Price}, {Shipping})'),
      about(
        'AVERAGE',
        'number, …',
        'The average of all numbers that are not empty.',
        'AVERAGE({Test 1}, {Test 2})',
      ),
      about('MIN', 'value, …', 'The lowest number or the earliest date.', 'MIN({Price}, 100)'),
      about('MAX', 'value, …', 'The highest number or the latest date.', 'MAX({Start}, {End})'),
      about(
        'ROUND',
        'number, [digits]',
        'Rounds to this many digits after the point, or to a whole number.',
        'ROUND({Price} * 1.18, 2)',
      ),
      about('FLOOR', 'number', 'Rounds down to a whole number.', 'FLOOR({Hours})'),
      about('CEILING', 'number', 'Rounds up to a whole number.', 'CEILING({People} / 4)'),
      about('ABS', 'number', 'The number without its minus sign.', 'ABS({Change})'),
      about('MOD', 'number, divisor', 'What is left after a division.', 'MOD({Number}, 2) = 0'),
      about('POWER', 'number, exponent', 'Multiplies a number by itself.', 'POWER({Side}, 2)'),
      about('SQRT', 'number', 'The square root.', 'SQRT({Area})'),
      about('VALUE', 'text', 'Reads a text as a number.', 'VALUE("1,250.50")'),
    ],
  },
  {
    group: 'Text',
    functions: [
      about(
        'CONCAT',
        'value, …',
        'Puts values together as one text, like &.',
        'CONCAT({First name}, " ", {Last name})',
      ),
      about(
        'TEXT',
        'value',
        'Turns a number, date or checkbox into text.',
        'IF({Price}, TEXT({Price}), "Free")',
      ),
      about('LEN', 'text', 'Counts the characters.', 'LEN({Name})'),
      about('LOWER', 'text', 'Changes all letters to lower case.', 'LOWER({Email})'),
      about('UPPER', 'text', 'Changes all letters to upper case.', 'UPPER({Code})'),
      about('TRIM', 'text', 'Removes spaces at the start and end.', 'TRIM({Name})'),
      about('LEFT', 'text, count', 'The first characters.', 'LEFT({Name}, 1)'),
      about('RIGHT', 'text, count', 'The last characters.', 'RIGHT({Phone}, 4)'),
      about(
        'MID',
        'text, start, [count]',
        'Characters from the middle. The first one has the number 1.',
        'MID({Code}, 3, 2)',
      ),
      about(
        'REPLACE',
        'text, search, replacement',
        'Replaces a text everywhere it occurs.',
        'REPLACE({Phone}, " ", "")',
      ),
      about(
        'CONTAINS',
        'text, search',
        'Whether a text occurs in another one, in upper or lower case.',
        'CONTAINS({Notes}, "urgent")',
      ),
      about(
        'FIND',
        'search, text',
        'Where a text starts in another one, or 0. Upper and lower case matter.',
        'FIND("@", {Email})',
      ),
      about(
        'ENCODEURL',
        'text',
        'Makes a text ready to be part of an address.',
        '"https://example.com/?q=" & ENCODEURL({Name})',
      ),
    ],
  },
  {
    group: 'Dates',
    functions: [
      about('TODAY', '', 'The current day (UTC).', '{Due} < TODAY()'),
      about('NOW', '', 'The current day and time (UTC).', 'DATEDIFF({Start}, NOW(), "hours")'),
      about(
        'DATE',
        'year, month, day',
        'Makes a date from numbers, or from a text such as "2026-12-31".',
        'DATE(YEAR({Due}), 1, 1)',
      ),
      about(
        'DATEADD',
        'date, count, unit',
        'Moves a date by minutes, hours, days, weeks, months or years.',
        'DATEADD({Due}, 2, "weeks")',
      ),
      about(
        'DATEDIFF',
        'from, to, unit',
        'Counts the whole minutes, hours, days, weeks, months or years between two dates.',
        'DATEDIFF({Birthday}, TODAY(), "years")',
      ),
      about('YEAR', 'date', 'The year of a date.', 'YEAR({Due})'),
      about('MONTH', 'date', 'The month, from 1 to 12.', 'MONTH({Due})'),
      about('DAY', 'date', 'The day of the month, from 1 to 31.', 'DAY({Due})'),
      about('WEEKDAY', 'date', 'The day of the week: 1 is Monday, 7 is Sunday.', 'WEEKDAY({Due})'),
      about('HOUR', 'date', 'The hour (UTC), from 0 to 23.', 'HOUR({Start})'),
      about('MINUTE', 'date', 'The minute, from 0 to 59.', 'MINUTE({Start})'),
      about(
        'FORMATDATE',
        'date, format',
        'Writes a date as text. YYYY, YY, MMMM, MMM, MM, M, DD, D, dddd, ddd, HH and mm stand for its parts.',
        'FORMATDATE({Due}, "D MMMM YYYY")',
      ),
    ],
  },
  {
    group: 'Record',
    functions: [
      about(
        'RECORD_ID',
        '',
        'The ID of the record, as in the API.',
        '"https://example.com/orders/" & RECORD_ID()',
      ),
    ],
  },
];

const DATE_PARTS = [
  'YYYY',
  'YY',
  'MMMM',
  'MMM',
  'MM',
  'M',
  'dddd',
  'ddd',
  'DD',
  'D',
  'HH',
  'H',
  'hh',
  'h',
  'mm',
  'm',
  'ss',
  'A',
  'a',
] as const;
export type DatePart = (typeof DATE_PARTS)[number];

/**
 * Takes the format of FORMATDATE apart. Letters are parts of the date, unless they are in square
 * brackets. If there is an unknown one, it is what comes back.
 */
export function splitDateFormat(
  format: string,
): ({ part: DatePart } | { text: string })[] | string {
  const found: ({ part: DatePart } | { text: string })[] = [];
  for (const [piece] of format.matchAll(/\[[^\]]*\]|([a-z])\1*|[^a-z[]+|\[/gi)) {
    // Many programs write years and days in lower case.
    const part = /^(yyyy|yy|dd|d)$/.test(piece) ? piece.toUpperCase() : piece;
    if ((DATE_PARTS as readonly string[]).includes(part)) found.push({ part: part as DatePart });
    else if (piece.startsWith('[') && piece.endsWith(']')) found.push({ text: piece.slice(1, -1) });
    else if (/^([^a-z]+|[tz])$/i.test(piece)) found.push({ text: piece });
    else return piece;
  }
  return found;
}
