import { showNumber, type FieldResult } from '@gridbase/shared';

/** How the numbers of a field look. */
export type NumberOptions = FieldResult['options'];

const formats = new Map<string, Intl.NumberFormat>();
function numberFormat(options: Intl.NumberFormatOptions) {
  const key = JSON.stringify(options);
  let format = formats.get(key);
  if (!format) formats.set(key, (format = new Intl.NumberFormat(undefined, options)));
  return format;
}

/** A number that was calculated: averages have more decimals than what they are made of. */
export function formatNumber(value: number | null, options: NumberOptions = {}): string {
  if (value === null) return '–';
  const { format, decimals = 0 } = options;
  if (format && format !== 'rating') return showNumber(value, options);
  return numberFormat({
    minimumFractionDigits: decimals,
    maximumFractionDigits: Math.max(2, decimals),
  }).format(value);
}

/** Short from 10,000 on: 12.5K. For places without much room. */
export function formatShort(value: number, options: NumberOptions = {}): string {
  const { format, currency } = options;
  if (format === 'percent' || format === 'duration') return formatNumber(value, options);
  const money = format === 'currency' && { style: 'currency' as const, currency };
  return numberFormat({
    ...money,
    ...(Math.abs(value) < 10_000
      ? { maximumFractionDigits: 2, trailingZeroDisplay: 'stripIfInteger' }
      : { notation: 'compact', maximumFractionDigits: 1 }),
  }).format(value);
}
