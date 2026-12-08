import type { AlertDirection } from '@energy/shared-types';
import type { Slot } from '../common/slot.js';

export interface AlertRule {
  id: string;
  direction: AlertDirection;
  thresholdCt: number;
}

export interface AlertTrigger {
  alertId: string;
  slotStartsAt: Date;
  valueCtKwh: number;
}

/** BELOW: value < threshold; ABOVE: value > threshold (both strict). */
export function evaluateAlerts(
  alerts: AlertRule[],
  slots: Slot[],
): AlertTrigger[] {
  const out: AlertTrigger[] = [];
  for (const alert of alerts) {
    for (const slot of slots) {
      const hit =
        alert.direction === 'BELOW'
          ? slot.valueCtKwh < alert.thresholdCt
          : slot.valueCtKwh > alert.thresholdCt;
      if (hit) {
        out.push({
          alertId: alert.id,
          slotStartsAt: slot.startsAt,
          valueCtKwh: slot.valueCtKwh,
        });
      }
    }
  }
  return out;
}
