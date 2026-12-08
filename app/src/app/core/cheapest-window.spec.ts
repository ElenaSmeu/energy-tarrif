import { cheapestWindow } from './cheapest-window';
import type { PricePointDto } from '@energy/shared-types';

const slots = (start: string, values: number[]): PricePointDto[] =>
  values.map((v, i) => ({ startsAt: new Date(Date.parse(start) + i * 900000).toISOString(), valueCtKwh: v }));

describe('cheapestWindow', () => {
  const now = new Date('2026-12-02T10:00:00Z'); // 11:00 Vienna
  it('finds the lowest-average 12-slot window among remaining slots of today (Vienna)', () => {
    const values = [...Array(8).fill(20), ...Array(12).fill(5), ...Array(8).fill(20)];
    const pts = slots('2026-12-02T10:00:00Z', values);
    const w = cheapestWindow(pts, now)!;
    expect(w.startsAt).toBe('2026-12-02T12:00:00.000Z');
    expect(w.endsAt).toBe('2026-12-02T15:00:00.000Z');
    expect(w.avgCtKwh).toBe(5);
  });
  it('ignores past slots', () => {
    const pts = slots('2026-12-02T06:00:00Z', [...Array(12).fill(1), ...Array(24).fill(9)]);
    const w = cheapestWindow(pts, now)!;
    expect(w.startsAt).toBe('2026-12-02T10:00:00.000Z');
    expect(w.avgCtKwh).toBe(9);
  });
  it('ignores slots of other Vienna days', () => {
    // 22:00Z = 23:00 Vienna; only 4 slots remain today
    const pts = slots('2026-12-02T22:00:00Z', Array(20).fill(1));
    expect(cheapestWindow(pts, new Date('2026-12-02T22:00:00Z'))).toBeNull();
  });
  it('returns null when fewer than 12 slots remain', () => {
    expect(cheapestWindow(slots('2026-12-02T10:00:00Z', Array(11).fill(1)), now)).toBeNull();
  });
  it('does not span a gap in the data', () => {
    const a = slots('2026-12-02T10:00:00Z', Array(6).fill(1));
    const b = slots('2026-12-02T14:00:00Z', Array(6).fill(1));
    expect(cheapestWindow([...a, ...b], now)).toBeNull();
  });
});
