import type { PricePointDto } from '@energy/shared-types';
import { viennaDateKey } from './vienna-time';

export const SLOT_MS = 15 * 60_000;
export const WINDOW_SLOTS = 12;

export interface CheapestWindow {
  startsAt: string;
  endsAt: string;
  avgCtKwh: number;
}

/**
 * Contiguous 3h (12-slot) window with the lowest average among slots that start at or after `now`
 * and fall on the same Vienna calendar day as `now`. Null if no full window remains.
 */
export function cheapestWindow(points: PricePointDto[], now: Date): CheapestWindow | null {
  const today = viennaDateKey(now);
  const slots = points
    .map((p) => ({ t: Date.parse(p.startsAt), v: p.valueCtKwh }))
    .filter((s) => s.t >= now.getTime() && viennaDateKey(new Date(s.t)) === today)
    .sort((a, b) => a.t - b.t);

  let best: { i: number; avg: number } | null = null;
  for (let i = 0; i + WINDOW_SLOTS <= slots.length; i++) {
    let sum = 0;
    let contiguous = true;
    for (let k = 0; k < WINDOW_SLOTS; k++) {
      if (k > 0 && slots[i + k]!.t - slots[i + k - 1]!.t !== SLOT_MS) {
        contiguous = false;
        break;
      }
      sum += slots[i + k]!.v;
    }
    if (!contiguous) continue;
    const avg = sum / WINDOW_SLOTS;
    if (best === null || avg < best.avg) best = { i, avg };
  }
  if (!best) return null;
  const start = slots[best.i]!.t;
  return {
    startsAt: new Date(start).toISOString(),
    endsAt: new Date(start + WINDOW_SLOTS * SLOT_MS).toISOString(),
    avgCtKwh: best.avg,
  };
}
