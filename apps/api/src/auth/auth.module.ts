import { DynamicModule, Module } from '@nestjs/common';
import { StaffAccessService } from './staff-access.service.js';
import { SupabaseTokenService } from './supabase-token.service.js';
import { StaffAuthGuard } from './staff-auth.guard.js';
import { AuthController } from './auth.controller.js';

@Module({
  providers: [StaffAccessService],
  exports: [StaffAccessService],
})
export class AuthModule {
  static register(supabaseUrl: string): DynamicModule {
    return {
      controllers: [AuthController],
      module: AuthModule,
      providers: [
        {
          provide: SupabaseTokenService,
          useFactory: () => new SupabaseTokenService(supabaseUrl),
        },
        StaffAuthGuard,
      ],
      exports: [SupabaseTokenService, StaffAuthGuard],
      global: true,
    };
  }
}
