import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DateTime } from 'luxon';
import { CLOCK, type Clock } from '../common/clock.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { shouldIngest } from './freshness.js';
import { IngestionService } from './ingestion.service.js';

/**
 * Lazy ingestion for serverless hosts without in-process cron: when a request
 * arrives after 17:30 Vienna and tomorrow's prices are missing, fetch them,
 * at most once per 15 minutes.
 */
@Injectable()
export class FreshnessService {
  private inFlight: Promise<void> | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly ingestion: IngestionService,
    private readonly config: ConfigService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async ensureFresh(): Promise<void> {
    if (this.config.get<string>('LAZY_INGEST') !== 'true') return;
    // Concurrent requests in one instance share a single check/run.
    this.inFlight ??= this.check().finally(() => (this.inFlight = null));
    return this.inFlight;
  }

  private async check(): Promise<void> {
    const now = this.clock();
    const tomorrow = DateTime.fromJSDate(now, { zone: 'Europe/Vienna' })
      .startOf('day')
      .plus({ days: 1 })
      .toJSDate();
    const [tomorrowPoint, lastRun] = await Promise.all([
      this.prisma.pricePoint.findFirst({
        where: { startsAt: tomorrow },
        select: { startsAt: true },
      }),
      this.prisma.ingestionRun.findFirst({
        orderBy: { startedAt: 'desc' },
        select: { startedAt: true },
      }),
    ]);
    if (
      shouldIngest({
        now,
        hasTomorrow: tomorrowPoint !== null,
        lastRunStartedAt: lastRun?.startedAt ?? null,
      })
    ) {
      await this.ingestion.run(); // never throws; failures are recorded as FAILED runs
    }
  }
}
