import type { Slot } from '../common/slot.js';

export const ALERT_EVALUATION = Symbol('ALERT_EVALUATION');

export interface AlertEvaluationHook {
  evaluate(slots: Slot[]): Promise<void>;
}
