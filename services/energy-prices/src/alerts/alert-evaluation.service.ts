import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../common/clock.js';
import type { Slot } from '../common/slot.js';
import type { AlertEvaluationHook } from '../ingestion/alert-evaluation.token.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { evaluateAlerts } from './alert-evaluator.js';

@Injectable()
export class AlertEvaluationService implements AlertEvaluationHook {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** Evaluates one alert against already-stored future slots. Errors propagate. */
  async evaluateAlert(alertId: string): Promise<void> {
    const alert = await this.prisma.alert.findUnique({
      where: { id: alertId },
    });
    if (!alert?.active) return;
    const rows = await this.prisma.pricePoint.findMany({
      where: { startsAt: { gte: this.clock() } },
      orderBy: { startsAt: 'asc' },
    });
    const triggers = evaluateAlerts(
      [
        {
          id: alert.id,
          direction: alert.direction,
          thresholdCt: alert.thresholdCt.toNumber(),
        },
      ],
      rows.map((r) => ({
        startsAt: r.startsAt,
        valueCtKwh: r.valueCtKwh.toNumber(),
      })),
    );
    if (triggers.length === 0) return;
    await this.prisma.alertEvent.createMany({
      data: triggers,
      skipDuplicates: true,
    });
  }

  async evaluate(slots: Slot[]): Promise<void> {
    if (slots.length === 0) return;
    const alerts = await this.prisma.alert.findMany({
      where: { active: true },
    });
    const triggers = evaluateAlerts(
      alerts.map((a) => ({
        id: a.id,
        direction: a.direction,
        thresholdCt: a.thresholdCt.toNumber(),
      })),
      slots,
    );
    if (triggers.length === 0) return;
    await this.prisma.alertEvent.createMany({
      data: triggers,
      skipDuplicates: true,
    });
  }
}
