import { DynamicModule, Module } from '@nestjs/common';
import { ASSESSMENT_SLA_HOURS } from './dashboard-policy.js';
import { DashboardService } from './dashboard.service.js';
import { DashboardController } from './dashboard.controller.js';

@Module({})
export class DashboardModule {
  static register(assessmentSlaHours: number): DynamicModule {
    return {
      module: DashboardModule,
      controllers: [DashboardController],
      providers: [
        DashboardService,
        {
          provide: ASSESSMENT_SLA_HOURS,
          useValue: assessmentSlaHours,
        },
      ],
    };
  }
}
