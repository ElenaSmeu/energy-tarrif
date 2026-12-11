import type { Slot } from '../common/slot.js';

/**
 * Deterministic running-cost math for appliance programs. The LLM never
 * produces a price: every cost figure shown to users comes from here.
 */

const SLOT_MIN = 15;
const SLOT_MS = SLOT_MIN * 60_000;

const round = (v: number, d: number): number => {
  const f = 10 ** d;
  return Math.round((v + Number.EPSILON) * f) / f;
};

/**
 * Billed duration (rounded up to whole 15-minute slots) and the flat average
 * power that preserves the program's total energy over it.
 */
export function programLoad(
  energyKwh: number,
  durationMin: number,
): { billedMin: number; powerKw: number } {
  if (!(durationMin > 0)) throw new RangeError('durationMin must be > 0');
  if (!(energyKwh >= 0)) throw new RangeError('energyKwh must be >= 0');
  const billedMin = Math.ceil(durationMin / SLOT_MIN) * SLOT_MIN;
  return { billedMin, powerKw: round(energyKwh / (billedMin / 60), 3) };
}

/** Cost in ct of a run starting at `start`; null if any slot of the run is missing. */
export function runCostCt(
  slots: Slot[],
  start: Date,
  billedMin: number,
  powerKw: number,
): number | null {
  const byStart = new Map(slots.map((s) => [s.startsAt.getTime(), s]));
  const n = Math.round(billedMin / SLOT_MIN);
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const slot = byStart.get(start.getTime() + i * SLOT_MS);
    if (!slot) return null;
    sum += slot.valueCtKwh;
  }
  return round(sum * powerKw * (SLOT_MIN / 60), 2);
}

/** `now` rounded up to the next 15-minute boundary (unchanged if on one). */
export function nextSlotStart(now: Date): Date {
  return new Date(Math.ceil(now.getTime() / SLOT_MS) * SLOT_MS);
}

/** Monthly cost from per-day cheapest-run costs; null without history. */
export function monthlyCostCt(
  dailyCheapestCt: number[],
  cyclesPerWeek: number,
): { monthlyCt: number | null; basisDays: number } {
  const basisDays = dailyCheapestCt.length;
  if (basisDays === 0) return { monthlyCt: null, basisDays };
  const mean = dailyCheapestCt.reduce((a, b) => a + b, 0) / basisDays;
  return { monthlyCt: round((mean * cyclesPerWeek * 52) / 12, 2), basisDays };
}
