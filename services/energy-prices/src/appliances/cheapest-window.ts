import type { Slot } from '../common/slot.js';

export interface CheapestWindow {
  startsAt: Date;
  endsAt: Date;
  avgCtKwh: number;
  estimatedCostCt: number;
}

const round = (v: number, d: number): number => {
  const f = 10 ** d;
  return Math.round((v + Number.EPSILON) * f) / f;
};

/**
 * Cheapest run of contiguous slots within [start, end). Earliest wins ties.
 * Returns null when no full window of consecutive slots fits.
 */
export function findCheapestWindow(
  slots: Slot[],
  durationMin: number,
  powerKw: number,
  start: Date,
  end: Date,
  intervalMin = 15,
): CheapestWindow | null {
  const n = Math.round(durationMin / intervalMin);
  if (n < 1) return null;
  const step = intervalMin * 60_000;
  const s = slots
    .filter((x) => x.startsAt >= start && x.startsAt < end)
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());

  let best: { i: number; sum: number } | null = null;
  for (let i = 0; i + n <= s.length; i++) {
    let sum = 0;
    let ok = true;
    for (let k = 0; k < n; k++) {
      if (
        k > 0 &&
        s[i + k].startsAt.getTime() - s[i + k - 1].startsAt.getTime() !== step
      ) {
        ok = false;
        break;
      }
      sum += s[i + k].valueCtKwh;
    }
    if (ok && (best === null || sum < best.sum - 1e-9)) best = { i, sum };
  }
  if (!best) return null;
  const startsAt = s[best.i].startsAt;
  return {
    startsAt,
    endsAt: new Date(startsAt.getTime() + n * step),
    avgCtKwh: round(best.sum / n, 3),
    estimatedCostCt: round((best.sum * powerKw * intervalMin) / 60, 2),
  };
}
