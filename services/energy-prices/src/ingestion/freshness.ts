import { DateTime } from 'luxon';

const TZ = 'Europe/Vienna';
const THROTTLE_MS = 15 * 60_000;
/** Day-ahead prices are published around noon; only look for them from 17:30 Vienna. */
const EARLIEST_MINUTE = 17 * 60 + 30;

export interface FreshnessInput {
  now: Date;
  hasTomorrow: boolean;
  lastRunStartedAt: Date | null;
}

/** Whether a lazy ingestion should start now. */
export function shouldIngest({
  now,
  hasTomorrow,
  lastRunStartedAt,
}: FreshnessInput): boolean {
  const local = DateTime.fromJSDate(now, { zone: TZ });
  if (local.hour * 60 + local.minute < EARLIEST_MINUTE) return false;
  if (hasTomorrow) return false;
  return (
    lastRunStartedAt === null ||
    now.getTime() - lastRunStartedAt.getTime() >= THROTTLE_MS
  );
}
