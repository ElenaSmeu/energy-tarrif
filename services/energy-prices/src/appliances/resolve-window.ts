import { DateTime } from 'luxon';

const toMin = (hhmm: string): number => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

/** Window length in minutes; latestEnd <= earliestStart means it crosses midnight. */
export function windowLengthMin(
  earliestStart: string,
  latestEnd: string,
): number {
  const s = toMin(earliestStart);
  const e = toMin(latestEnd);
  return e > s ? e - s : e + 1440 - s;
}

/** Resolves local 'HH:mm' times on a Vienna calendar day into real instants. */
export function resolveWindow(
  date: string,
  earliestStart: string,
  latestEnd: string,
  zone = 'Europe/Vienna',
): { start: Date; end: Date } {
  const start = DateTime.fromISO(`${date}T${earliestStart}`, { zone });
  let end = DateTime.fromISO(`${date}T${latestEnd}`, { zone });
  if (toMin(latestEnd) <= toMin(earliestStart)) end = end.plus({ days: 1 });
  return { start: start.toJSDate(), end: end.toJSDate() };
}
