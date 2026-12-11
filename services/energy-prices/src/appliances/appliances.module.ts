import { Module } from '@nestjs/common';
import { IngestionModule } from '../ingestion/ingestion.module.js';
import { ManualsModule } from '../manuals/manuals.module.js';
import { PricesModule } from '../prices/prices.module.js';
import { AppliancesController } from './appliances.controller.js';
import { AppliancesService } from './appliances.service.js';

@Module({
  imports: [PricesModule, IngestionModule, ManualsModule],
  controllers: [AppliancesController],
  providers: [AppliancesService],
})
export class AppliancesModule {}
