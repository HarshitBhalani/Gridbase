/** Dates are texts like 2026-12-31, and months like 2026-12, so no time zone can move them. */
const DAY = 86_400_000;

const toDate = (time: number) => new Date(time).toISOString().slice(0, 10);
const timeOf = (date: string) => Date.parse(`${date}T00:00Z`);

/** Where the user is. */
export function today() {
  const now = new Date();
  return toDate(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
}

export function addMonths(month: string, count: number) {
  const date = new Date(timeOf(`${month}-01`));
  date.setUTCMonth(date.getUTCMonth() + count);
  return date.toISOString().slice(0, 7);
}

/** All days of the weeks that a month is part of. `firstDay` is 0 for weeks from Sunday. */
export function daysAround(month: string, firstDay: number): string[] {
  const start = timeOf(`${month}-01`);
  const before = (new Date(start).getUTCDay() - firstDay + 7) % 7;
  const length = (timeOf(`${addMonths(month, 1)}-01`) - start) / DAY;
  const count = Math.ceil((before + length) / 7) * 7;
  return Array.from({ length: count }, (_, index) => toDate(start + (index - before) * DAY));
}

/** The first day of a week as most people around the user count: 0 is Sunday. */
export function firstDayOfWeek() {
  const locale = new Intl.Locale(navigator.language) as Intl.Locale & {
    getWeekInfo?: () => { firstDay: number };
  };
  return (locale.getWeekInfo?.().firstDay ?? 1) % 7;
}

export const formatDay = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(undefined, { ...options, timeZone: 'UTC' }).format(timeOf(date));
