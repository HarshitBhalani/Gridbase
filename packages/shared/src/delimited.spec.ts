import { describe, expect, it } from 'vitest';
import { parseDelimited, toDelimited } from './delimited.js';

describe('delimited text', () => {
  it.each([
    [
      [
        ['a', 'b'],
        ['c', ''],
      ],
    ],
    [
      [
        ['tab\there', 'line\nbreak', 'say "hi"'],
        ['', '', ''],
      ],
    ],
    [[['']]],
    [[['"start', 'end"', '""']]],
  ])('survives a round trip: %j', (rows) => {
    expect(parseDelimited(toDelimited(rows, '\t'), '\t')).toEqual(rows);
  });

  it('reads Windows line breaks and ignores the last one', () => {
    expect(parseDelimited('a\tb\r\nc\td\r\n', '\t')).toEqual([
      ['a', 'b'],
      ['c', 'd'],
    ]);
  });

  it('keeps quotes that do not wrap the whole cell', () => {
    expect(parseDelimited('"12" pipe\tb', '\t')).toEqual([['"12" pipe', 'b']]);
    expect(parseDelimited('5" pipe', '\t')).toEqual([['5" pipe']]);
    expect(parseDelimited('"open', '\t')).toEqual([['"open']]);
  });

  it('keeps the other delimiter as text', () => {
    const rows = [['1,5', 'a\tb']];
    expect(toDelimited(rows, ',')).toBe('"1,5",a\tb');
    expect(parseDelimited(toDelimited(rows, ','), ',')).toEqual(rows);
  });

  it('reads very long and unfinished quoted cells quickly', () => {
    const long = 'x"\n'.repeat(500_000);
    expect(parseDelimited(toDelimited([[long]], ','), ',')).toEqual([[long]]);
    expect(parseDelimited(`${'"a,'.repeat(100_000)}`, ',')).toHaveLength(1);
  });
});
