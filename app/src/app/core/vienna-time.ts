export const VIENNA_TZ = 'Europe/Vienna';

const dtf = (opts: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: VIENNA_TZ, hourCycle: 'h23', ...opts });

const ymdFmt = dtf({ year: 'numeric', month: '2-digit', day: '2-digit' });
const partsFmt = dtf({
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

/** 'YYYY-MM-DD' of the Vienna calendar day containing `d`. */
export function viennaDateKey(d: Date): string {
  const p = Object.fromEntries(ymdFmt.formatToParts(d).map((x) => [x.type, x.value]));
  return `${p['year']}-${p['month']}-${p['day']}`;
}

/** Vienna's UTC offset (ms) at instant `ms`. */
function offsetMs(ms: number): number {
  const p = Object.fromEntries(partsFmt.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  const wall = Date.UTC(+p['year']!, +p['month']! - 1, +p['day']!, +p['hour']!, +p['minute']!, +p['second']!);
  return wall - Math.floor(ms / 1000) * 1000;
}

/** UTC instant of Vienna midnight of the calendar day containing `d`, shifted by `dayOffset` days. */
export function viennaDayStart(d: Date, dayOffset = 0): Date {
  const [y, m, day] = viennaDateKey(d).split('-').map(Number);
  const guess = Date.UTC(y!, m! - 1, day! + dayOffset);
  return new Date(guess - offsetMs(guess - offsetMs(guess)));
}

const timeFmt = dtf({ hour: '2-digit', minute: '2-digit' });
const dateFmt = dtf({ day: '2-digit', month: '2-digit' });
const dateTimeFmt = dtf({ day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

export const formatTime = (iso: string | Date) => timeFmt.format(new Date(iso));
export const formatDate = (iso: string | Date) => dateFmt.format(new Date(iso));
export const formatDateTime = (iso: string | Date) => dateTimeFmt.format(new Date(iso));
