const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
const compact = new Intl.NumberFormat(undefined, {
  notation: 'compact',
  maximumFractionDigits: 1,
});

export const formatNumber = (value: number | null) => (value === null ? '–' : number.format(value));

/** Short from 10,000 on: 12.5K. For places without much room. */
export const formatShort = (value: number) =>
  Math.abs(value) < 10_000 ? number.format(value) : compact.format(value);
