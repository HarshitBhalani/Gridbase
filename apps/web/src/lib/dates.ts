import { timeText } from '@gridbase/shared';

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

/** A moment for a field of the type "datetime-local", which shows it where the user is. */
export const localTime = (moment: string) => timeText(moment, true).replace(' ', 'T');
export const TIME_LIMITS = { min: '0001-01-02T00:00', max: '9999-12-30T23:59' };

const STEPS = [
  ['year', 31_536_000],
  ['month', 2_592_000],
  ['week', 604_800],
  ['day', 86_400],
  ['hour', 3_600],
  ['minute', 60],
] as const;
const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });

/** How long ago a moment was, such as "5 minutes ago". */
export function timeAgo(moment: string, now: number) {
  const seconds = (now - Date.parse(moment)) / 1000;
  const step = STEPS.find(([, size]) => seconds >= size);
  return step ? relative.format(-Math.floor(seconds / step[1]), step[0]) : 'just now';
}
