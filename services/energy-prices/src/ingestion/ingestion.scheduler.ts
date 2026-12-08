import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { IngestionService } from './ingestion.service.js';

const TZ = 'Europe/Vienna';

@Injectable()
export class IngestionScheduler implements OnApplicationBootstrap {
  private readonly logger = new Logger(IngestionScheduler.name);

  constructor(
    private readonly ingestion: IngestionService,
    private readonly config: ConfigService,
  ) {}

  onApplicationBootstrap(): void {
    if (this.config.get<string>('INGEST_ON_START') === 'false') return;
    // Fire and forget so a slow upstream never blocks startup; run() never throws.
    void this.safeRun('startup');
  }

  @Cron('15 17 * * *', { timeZone: TZ })
  afternoon(): Promise<void> {
    return this.safeRun('cron afternoon');
  }

  @Cron('30 18 * * *', { timeZone: TZ })
  evening(): Promise<void> {
    return this.safeRun('cron evening');
  }

  @Cron('0 21 * * *', { timeZone: TZ })
  night(): Promise<void> {
    return this.safeRun('cron night');
  }

  private async safeRun(label: string): Promise<void> {
    try {
      const r = await this.ingestion.run();
      this.logger.log(`Ingestion (${label}): ${r.status}`);
    } catch (err) {
      this.logger.error(`Ingestion (${label}) threw: ${String(err)}`);
    }
  }
}
