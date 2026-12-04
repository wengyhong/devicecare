import { DynamicModule, Module } from '@nestjs/common';
import { ClaimsService } from './claims.service.js';
import { RETURN_WINDOW_DAYS } from './claim-policy.js';
import { ClaimsController } from './claims.controller.js';

@Module({})
export class ClaimsModule {
  static register(returnWindowDays: number): DynamicModule {
    return {
      module: ClaimsModule,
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
