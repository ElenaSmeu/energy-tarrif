import { Module } from '@nestjs/common';
import { IngestionController } from './ingestion.controller.js';
import { IngestionScheduler } from './ingestion.scheduler.js';
import { IngestionService } from './ingestion.service.js';
import { SmartEnergyClient } from './smart-energy.client.js';

@Module({
  controllers: [IngestionController],
  providers: [SmartEnergyClient, IngestionService, IngestionScheduler],
  exports: [IngestionService],
})
export class IngestionModule {}
