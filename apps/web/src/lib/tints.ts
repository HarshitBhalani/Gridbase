/** Soft colours that tell choices, bases and tables apart. Never the only sign of a meaning. */
const TINTS = [
  'bg-sky-100 text-sky-900 dark:bg-sky-400/20 dark:text-sky-100',
  'bg-emerald-100 text-emerald-900 dark:bg-emerald-400/20 dark:text-emerald-100',
  'bg-amber-100 text-amber-900 dark:bg-amber-400/20 dark:text-amber-100',
  'bg-rose-100 text-rose-900 dark:bg-rose-400/20 dark:text-rose-100',
  'bg-violet-100 text-violet-900 dark:bg-violet-400/20 dark:text-violet-100',
  'bg-orange-100 text-orange-900 dark:bg-orange-400/20 dark:text-orange-100',
  'bg-teal-100 text-teal-900 dark:bg-teal-400/20 dark:text-teal-100',
];

const BARS = [
  'bg-sky-400',
  'bg-emerald-400',
  'bg-amber-400',
  'bg-rose-400',
  'bg-violet-400',
  'bg-orange-400',
  'bg-teal-400',
];

/** The stronger version of `tintAt`, for small marks. */
export const barAt = (index: number) => BARS[index % BARS.length]!;
export const tintAt = (index: number) => TINTS[index % TINTS.length]!;

/** The same thing always gets the same colour. */
export function tintOf(id: string) {
  let sum = 0;
  for (const char of id) sum = (sum * 31 + char.charCodeAt(0)) % 9973;
  return tintAt(sum);
}
