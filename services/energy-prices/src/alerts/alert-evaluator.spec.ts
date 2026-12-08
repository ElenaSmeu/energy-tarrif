import { evaluateAlerts, type AlertRule } from './alert-evaluator.js';

const slots = [27.374, 27.602, 29.287].map((v, i) => ({
  startsAt: new Date(Date.UTC(2026, 11, 2, 0, i * 15)),
  valueCtKwh: v,
}));

describe('evaluateAlerts', () => {
  it('BELOW 28 triggers for 2 slots', () => {
    const r = evaluateAlerts(
      [{ id: 'a', direction: 'BELOW', thresholdCt: 28 }],
      slots,
    );
    expect(r).toEqual([
      { alertId: 'a', slotStartsAt: slots[0].startsAt, valueCtKwh: 27.374 },
      { alertId: 'a', slotStartsAt: slots[1].startsAt, valueCtKwh: 27.602 },
    ]);
  });

  it('ABOVE 29.287 is strict (no trigger)', () => {
    expect(
      evaluateAlerts(
        [{ id: 'a', direction: 'ABOVE', thresholdCt: 29.287 }],
        slots,
      ),
    ).toEqual([]);
  });

  it('BELOW is strict at equality', () => {
    expect(
      evaluateAlerts(
        [{ id: 'a', direction: 'BELOW', thresholdCt: 27.374 }],
        slots,
      ),
    ).toEqual([]);
  });

  it('returns [] for no alerts', () => {
    expect(evaluateAlerts([], slots)).toEqual([]);
  });

  it('handles two alerts across three slots', () => {
    const alerts: AlertRule[] = [
      { id: 'b', direction: 'BELOW', thresholdCt: 27.5 },
      { id: 'c', direction: 'ABOVE', thresholdCt: 27.5 },
    ];
    const r = evaluateAlerts(alerts, slots).map((t) => [
      t.alertId,
      t.slotStartsAt.getTime(),
    ]);
    expect(r).toEqual([
      ['b', slots[0].startsAt.getTime()],
      ['c', slots[1].startsAt.getTime()],
      ['c', slots[2].startsAt.getTime()],
    ]);
  });
});
