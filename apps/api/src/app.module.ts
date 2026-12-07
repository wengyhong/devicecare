import { Module } from '@nestjs/common';
import type { DynamicModule } from '@nestjs/common';
import { HealthController } from './health/health.controller.js';
import { DatabaseModule } from './database/database.module.js';
import { AuthModule } from './auth/auth.module.js';
import { DeviceModule } from './devices/device.module.js';
import { ClaimsModule } from './claims/claims.module.js';

@Module({ controllers: [HealthController] })
export class AppModule {
  static register(
    databaseUrl: string,
    supabaseUrl: string,
    returnWindowDays: number,
  ): DynamicModule {
    return {
      module: AppModule,
      imports: [
        DatabaseModule.register(databaseUrl),
        AuthModule.register(supabaseUrl),
        DeviceModule,
        ClaimsModule.register(returnWindowDays),
      ],
    };
  }
}
