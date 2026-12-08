import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { CLOCK, type Clock } from '../common/clock.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  ALERT_EVALUATION,
  type AlertEvaluationHook,
} from './alert-evaluation.token.js';
import { SmartEnergyClient } from './smart-energy.client.js';

export interface IngestionResult {
  status: 'SUCCESS' | 'FAILED';
  rowsUpserted: number;
  newSlots: { startsAt: Date; valueCtKwh: number }[];
}

@Injectable()
export class IngestionService {
  private readonly logger = new Logger(IngestionService.name);

  constructor(
    private readonly client: SmartEnergyClient,
    private readonly prisma: PrismaService,
    @Inject(CLOCK) private readonly clock: Clock,
    @Optional()
    @Inject(ALERT_EVALUATION)
    private readonly alertHook?: AlertEvaluationHook,
  ) {}

  /** Never throws: failures are recorded as a FAILED IngestionRun. */
  async run(): Promise<IngestionResult> {
    const failed: IngestionResult = {
      status: 'FAILED',
      rowsUpserted: 0,
      newSlots: [],
    };
    let runId: string;
    try {
      const run = await this.prisma.ingestionRun.create({
        data: { status: 'RUNNING', startedAt: this.clock() },
      });
      runId = run.id;
    } catch (err) {
      this.logger.error(`Could not record ingestion run: ${String(err)}`);
      return failed;
    }

    let result: IngestionResult;
    let errorMessage: string | null = null;
    try {
      result = await this.ingest();
    } catch (err) {
      errorMessage = err instanceof Error ? err.message : String(err);
      this.logger.error(`Ingestion failed: ${errorMessage}`);
      result = failed;
    }

    try {
      await this.prisma.ingestionRun.update({
        where: { id: runId },
        data: {
          status: result.status,
          rowsUpserted: result.rowsUpserted,
          finishedAt: this.clock(),
          error: errorMessage,
        },
      });
    } catch (err) {
      this.logger.error(`Could not finalize ingestion run: ${String(err)}`);
      return failed;
    }

    if (this.alertHook && result.newSlots.length > 0) {
      try {
        await this.alertHook.evaluate(result.newSlots);
      } catch (err) {
        this.logger.error(`Alert evaluation failed: ${String(err)}`);
      }
    }
    return result;
  }

  private async ingest(): Promise<IngestionResult> {
    const { tariff, intervalMin, points } = await this.client.fetchPrices();
    const now = this.clock();

    const existing = await this.prisma.pricePoint.findMany({
      where: { tariff, startsAt: { in: points.map((p) => p.startsAt) } },
      select: { startsAt: true },
    });
    const known = new Set(existing.map((e) => e.startsAt.getTime()));

    await this.prisma.$transaction(
      points.map((p) =>
        this.prisma.pricePoint.upsert({
          where: { tariff_startsAt: { tariff, startsAt: p.startsAt } },
          create: {
            tariff,
            startsAt: p.startsAt,
            intervalMin,
            valueCtKwh: p.valueCtKwh,
          },
          update: { intervalMin, valueCtKwh: p.valueCtKwh, fetchedAt: now },
        }),
      ),
    );

    const newSlots = points.filter(
      (p) =>
        !known.has(p.startsAt.getTime()) &&
        p.startsAt.getTime() >= now.getTime(),
    );
    return { status: 'SUCCESS', rowsUpserted: points.length, newSlots };
  }
}
