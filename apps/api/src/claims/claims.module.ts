import { DynamicModule, Module } from '@nestjs/common';
import { ClaimsService } from './claims.service.js';
import { RETURN_WINDOW_DAYS } from './claim-policy.js';
import { ClaimsController } from './claims.controller.js';
import { AutomationModule } from '../automation/automation.module.js';
import { N8nDeliveryConfiguration } from '../automation/automation-policy.js';

@Module({})
export class ClaimsModule {
  static register(
    returnWindowDays: number,
    callbackSecret?: string,
    deliveryConfiguration?: Readonly<N8nDeliveryConfiguration>,
    assessmentSlaHours?: number,
  ): DynamicModule {
    return {
      module: ClaimsModule,
      imports: [
        AutomationModule.register(
          callbackSecret,
          deliveryConfiguration,
          assessmentSlaHours,
        ),
      ],
      controllers: [ClaimsController],
      providers: [
        ClaimsService,
        {
          provide: RETURN_WINDOW_DAYS,
          useValue: returnWindowDays,
        },
      ],
    };
  }
}
