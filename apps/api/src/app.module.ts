import { Module } from '@nestjs/common';
import type { DynamicModule } from '@nestjs/common';
import { HealthController } from './health/health.controller.js';
import { DatabaseModule } from './database/database.module.js';

@Module({ controllers: [HealthController] })
export class AppModule {
  static register(databaseUrl: string): DynamicModule {
    return {
      module: AppModule,
      imports: [DatabaseModule.register(databaseUrl)],
    };
  }
}
