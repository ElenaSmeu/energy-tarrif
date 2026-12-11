import type { Slot } from '../common/slot.js';
import {
  monthlyCostCt,
  nextSlotStart,
  programLoad,
  runCostCt,
} from './program-cost.js';

const slotsFrom = (iso: string, values: number[]): Slot[] =>
  values.map((valueCtKwh, i) => ({
    startsAt: new Date(new Date(iso).getTime() + i * 15 * 60_000),
    valueCtKwh,
  }));

describe('programLoad', () => {
  it('rounds duration up to whole slots and preserves total energy', () => {
    expect(programLoad(0.85, 220)).toEqual({ billedMin: 225, powerKw: 0.227 });
    expect(programLoad(0.8, 45)).toEqual({ billedMin: 45, powerKw: 1.067 });
  });
  it('rounds 3h 37m up to 3h 45m', () => {
    expect(programLoad(1, 217).billedMin).toBe(225);
  });
  it('rejects non-positive durations and negative energy', () => {
    expect(() => programLoad(1, 0)).toThrow(RangeError);
    expect(() => programLoad(-1, 60)).toThrow(RangeError);
  });
});

describe('runCostCt', () => {
  const start = new Date('2026-12-02T01:00:00Z');

  it('sums price × power × 0.25 h over the run', () => {
    expect(
      runCostCt(
        slotsFrom('2026-12-02T01:00:00Z', [20, 20, 20, 20]),
        start,
        60,
        1,
      ),
    ).toBe(20);
  });
  it('returns null when a slot is missing', () => {
    const threeSlots = slotsFrom('2026-12-02T01:00:00Z', [20, 20, 20]);
    expect(runCostCt(threeSlots, start, 60, 1)).toBeNull();
  });
  it('ignores slots outside the run', () => {
    const slots = slotsFrom('2026-12-02T00:45:00Z', [99, 10, 30, 99]);
    expect(runCostCt(slots, start, 30, 2)).toBe(20); // (10 + 30) × 2 kW × 0.25 h
  });
});

describe('nextSlotStart', () => {
  it('rounds up to the next quarter hour', () => {
    expect(nextSlotStart(new Date('2026-12-02T10:07:00Z')).toISOString()).toBe(
      '2026-12-02T10:15:00.000Z',
    );
  });
  it('keeps a time already on a boundary', () => {
    expect(nextSlotStart(new Date('2026-12-02T10:15:00Z')).toISOString()).toBe(
      '2026-12-02T10:15:00.000Z',
    );
  });
});

describe('monthlyCostCt', () => {
  it('is null with no history', () => {
    expect(monthlyCostCt([], 3)).toEqual({ monthlyCt: null, basisDays: 0 });
  });
  it('scales the mean daily cost to a month', () => {
    expect(monthlyCostCt([10, 20], 3)).toEqual({
      monthlyCt: 195,
      basisDays: 2,
    });
  });
});
