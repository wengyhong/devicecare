import { Module } from '@nestjs/common';
import { AiModule } from './ai/ai.module.js';
import type { AiConfiguration } from './ai/ai-configuration.js';
import type { DynamicModule } from '@nestjs/common';
import { HealthController } from './health/health.controller.js';
import { DatabaseModule } from './database/database.module.js';
import { AuthModule } from './auth/auth.module.js';
import { DeviceModule } from './devices/device.module.js';
import { ClaimsModule } from './claims/claims.module.js';
import { AttachmentModule } from './attachments/attachment.module.js';

import { DEFAULT_ATTACHMENT_BUCKET } from './attachments/attachment-policy.js';
import { DashboardModule } from './dashboard/dashboard.module.js';
import { N8nDeliveryConfiguration } from './automation/automation-policy.js';

@Module({ controllers: [HealthController] })
export class AppModule {
  static register(
    databaseUrl: string,
    supabaseUrl: string,
    returnWindowDays: number,
    storageSecretKey?: string,
    storageBucket: string = DEFAULT_ATTACHMENT_BUCKET,
    assessmentSlaHours: number = 48,
    callbackSecret?: string,
    deliveryConfiguration?: Readonly<N8nDeliveryConfiguration>,
    aiConfiguration: AiConfiguration = { mode: 'mock' },
  ): DynamicModule {
    return {
      module: AppModule,
      imports: [
        DatabaseModule.register(databaseUrl),
        AuthModule.register(supabaseUrl),
        DeviceModule,
        ClaimsModule.register(
          returnWindowDays,
          callbackSecret,
          deliveryConfiguration,
          assessmentSlaHours,
        ),
        AttachmentModule.register(supabaseUrl, storageSecretKey, storageBucket),
        DashboardModule.register(assessmentSlaHours),
        AiModule.register(aiConfiguration),
      ],
    };
  }
}
