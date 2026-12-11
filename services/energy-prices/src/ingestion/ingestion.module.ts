import { Module } from '@nestjs/common';
import { FreshnessService } from './freshness.service.js';
import { IngestionController } from './ingestion.controller.js';
import { IngestionScheduler } from './ingestion.scheduler.js';
import { IngestionService } from './ingestion.service.js';
import { SmartEnergyClient } from './smart-energy.client.js';

@Module({
  controllers: [IngestionController],
  providers: [
    SmartEnergyClient,
    IngestionService,
    IngestionScheduler,
    FreshnessService,
  ],
  exports: [IngestionService, FreshnessService],
})
export class IngestionModule {}
