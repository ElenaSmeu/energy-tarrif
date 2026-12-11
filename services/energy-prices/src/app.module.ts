import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { CommonModule } from './common/common.module.js';
import { schedulingEnabled } from './common/runtime.js';
import { AlertsModule } from './alerts/alerts.module.js';
import { AppliancesModule } from './appliances/appliances.module.js';
import { AuthModule } from './auth/auth.module.js';
import { HealthController } from './health.controller.js';
import { IngestionModule } from './ingestion/ingestion.module.js';
import { ManualsModule } from './manuals/manuals.module.js';
import { PricesModule } from './prices/prices.module.js';
import { PrismaModule } from './prisma/prisma.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ...(schedulingEnabled(process.env) ? [ScheduleModule.forRoot()] : []),
    CommonModule,
    PrismaModule,
    AuthModule,
    IngestionModule,
    PricesModule,
    AlertsModule,
    AppliancesModule,
    ManualsModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
