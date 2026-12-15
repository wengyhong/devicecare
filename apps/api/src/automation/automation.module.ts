import { DynamicModule, Module } from '@nestjs/common';
import { OutboxService } from './outbox.service.js';
import { NotificationPreviewService } from './notification-preview.service.js';
import {
  AUTOMATION_CALLBACK_SECRET,
  N8N_DELIVERY_CONFIGURATION,
  N8nDeliveryConfiguration,
} from './automation-policy.js';
import { AutomationGuard } from './automation-callback.guard.js';
import { AutomationCallbackController } from './automation-callback.controller.js';
import { OutboxDispatcherService } from './outbox-dispatcher.service.js';
import { N8NWebhookClient } from './n8n-webhook-client.js';
import { OutboxWorkerService } from './outbox-worker.service.js';
import { AutomationAdminService } from './automation-admin.service.js';
import { AutomationAdminController } from './automation-admin.controller.js';
import { OverdueAssessmentScanService } from './overdue-assessment-scan.service.js';
import { OverdueAssessmentWorkerService } from './overdue-assessment-worker.service.js';

@Module({
  providers: [
    OutboxService,
    NotificationPreviewService,
    AutomationGuard,
    OutboxDispatcherService,
    N8NWebhookClient,
    OutboxWorkerService,
    OverdueAssessmentScanService,
  ],
  controllers: [AutomationCallbackController],

  exports: [OutboxService],
})
export class AutomationModule {
  static register(
    callbackSecret?: string,
    deliveryConfiguration?: Readonly<N8nDeliveryConfiguration>,
    assessmentSlaHours = 48,
  ): DynamicModule {
    return {
      module: AutomationModule,
      providers: [
        {
          provide: AUTOMATION_CALLBACK_SECRET,
          useValue: callbackSecret ?? null,
        },
        {
          provide: N8N_DELIVERY_CONFIGURATION,
          useValue: deliveryConfiguration ?? null,
        },

        AutomationAdminService,
        {
          provide: OverdueAssessmentWorkerService,
          inject: [OverdueAssessmentScanService, N8NWebhookClient],
          useFactory: (
            scan: OverdueAssessmentScanService,
            client: N8NWebhookClient,
          ) =>
            new OverdueAssessmentWorkerService(
              scan,
              client,
              assessmentSlaHours,
            ),
        },
      ],
      controllers: [AutomationAdminController],
    };
  }
}
