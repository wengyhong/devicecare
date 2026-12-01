import { Module } from '@nestjs/common';
import type { DynamicModule } from '@nestjs/common';
import { HealthController } from './health/health.controller.js';
import { DatabaseModule } from './database/database.module.js';
import { AuthModule } from './auth/auth.module.js';

@Module({ controllers: [HealthController] })
export class AppModule {
  static register(databaseUrl: string, supabaseUrl: string): DynamicModule {
    return {
      module: AppModule,
      imports: [
        DatabaseModule.register(databaseUrl),
        AuthModule.register(supabaseUrl),
      ],
    };
  }
}
