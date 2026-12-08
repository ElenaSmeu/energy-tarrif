import { Global, Module } from '@nestjs/common';
import { ALERT_EVALUATION } from '../ingestion/alert-evaluation.token.js';
import { AlertEvaluationService } from './alert-evaluation.service.js';
import { AlertsController } from './alerts.controller.js';
import { AlertsService } from './alerts.service.js';

@Global()
@Module({
  controllers: [AlertsController],
  providers: [
    AlertsService,
    AlertEvaluationService,
    { provide: ALERT_EVALUATION, useExisting: AlertEvaluationService },
  ],
  exports: [ALERT_EVALUATION],
})
export class AlertsModule {}
