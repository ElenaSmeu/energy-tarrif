import { readFileSync } from 'node:fs';
import { findCheapestWindow } from './cheapest-window.js';
import { resolveWindow, windowLengthMin } from './resolve-window.js';
import type { Slot } from '../common/slot.js';

const raw = JSON.parse(
  readFileSync(
    new URL('../../test/fixtures/price-2026-12-02.json', import.meta.url),
    'utf8',
  ),
) as { data: { date: string; value: number }[] };
const fixture: Slot[] = raw.data.map((d) => ({
  startsAt: new Date(d.date),
  valueCtKwh: d.value,
}));

const mk = (iso: string, n: number, v: number): Slot[] =>
  Array.from({ length: n }, (_, i) => ({
    startsAt: new Date(new Date(iso).getTime() + i * 900_000),
    valueCtKwh: v,
  }));

describe('findCheapestWindow', () => {
  it('finds the cheapest 120 min block on the fixture day (R1)', () => {
    const { start, end } = resolveWindow('2026-12-02', '00:00', '06:00');
    const r = findCheapestWindow(fixture, 120, 2, start, end);
    expect(r).toEqual({
      startsAt: new Date('2026-12-02T00:00:00.000Z'),
      endsAt: new Date('2026-12-02T02:00:00.000Z'),
      avgCtKwh: 27.307,
      estimatedCostCt: 109.23,
    });
  });

  it('computes cost: 60 min at 30 ct with 2 kW = 60 ct', () => {
    const slots = mk('2026-12-02T00:00:00Z', 8, 30);
    const r = findCheapestWindow(
      slots,
      60,
      2,
      new Date('2026-12-02T00:00:00Z'),
      new Date('2026-12-02T02:00:00Z'),
    );
    expect(r?.estimatedCostCt).toBe(60);
    expect(r?.avgCtKwh).toBe(30);
  });

  it('a missing slot breaks contiguity; no fit returns null', () => {
    const slots = [
      ...mk('2026-12-02T00:00:00Z', 2, 10),
      ...mk('2026-12-02T00:45:00Z', 2, 10), // gap at 00:30
    ];
    const s = new Date('2026-12-02T00:00:00Z');
    const e = new Date('2026-12-02T02:00:00Z');
    expect(findCheapestWindow(slots, 60, 1, s, e)).toBeNull();
    expect(findCheapestWindow(slots, 30, 1, s, e)?.startsAt).toEqual(s);
  });

  it('earliest wins ties', () => {
    const slots = mk('2026-12-02T00:00:00Z', 6, 5);
    const r = findCheapestWindow(
      slots,
      30,
      1,
      new Date('2026-12-02T00:00:00Z'),
      new Date('2026-12-02T02:00:00Z'),
    );
    expect(r?.startsAt).toEqual(new Date('2026-12-02T00:00:00Z'));
  });

  it('returns null with no slots', () => {
    expect(
      findCheapestWindow([], 60, 1, new Date(0), new Date(1e12)),
    ).toBeNull();
  });
});

describe('resolveWindow / windowLengthMin', () => {
  it('window crossing midnight ends next day', () => {
    const { start, end } = resolveWindow('2026-12-02', '22:00', '02:00');
    expect(start.toISOString()).toBe('2026-12-02T21:00:00.000Z');
    expect(end.toISOString()).toBe('2026-12-03T01:00:00.000Z');
    expect(windowLengthMin('22:00', '02:00')).toBe(240);
  });

  it('DST spring-forward day spans 5 real hours', () => {
    const { start, end } = resolveWindow('2027-03-28', '00:00', '06:00');
    expect((end.getTime() - start.getTime()) / 60_000).toBe(300);
  });

  it('equal times mean a full 24h window', () => {
    expect(windowLengthMin('08:00', '08:00')).toBe(1440);
  });
});
