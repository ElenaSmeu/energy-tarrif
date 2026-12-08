import { Module } from '@nestjs/common';
import { PricesModule } from '../prices/prices.module.js';
import { AppliancesController } from './appliances.controller.js';
import { AppliancesService } from './appliances.service.js';

@Module({
  imports: [PricesModule],
  controllers: [AppliancesController],
  providers: [AppliancesService],
})
export class AppliancesModule {}
