import 'reflect-metadata';
import { expect, it } from '@jest/globals';
import { Test } from '@nestjs/testing';
import { AiModule } from '../src/ai/ai.module.js';
import { CLAIM_SUMMARY_GENERATOR } from '../src/ai/claim-summary-generator.js';
import { ClaimSummaryService } from '../src/ai/claim-summary.service.js';
import { MockClaimSummaryGenerator } from '../src/ai/mock-claim-summary-generator.js';
import { DatabaseModule } from '../src/database/database.module.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { AuthModule } from '../src/auth/auth.module.js';

it('resolves the summary service and its mock generator through AiModule', async () => {
  const module = await Test.createTestingModule({
    imports: [
      DatabaseModule.register('postgresql://127.0.0.1:55433/devicecare_test'),
      AiModule,
      AuthModule.register('https://exampleproject.supabase.co'),
    ],
  })
    .overrideProvider(PrismaService)
    .useValue({})
    .compile();

  try {
    expect(module.get(ClaimSummaryService)).toBeInstanceOf(ClaimSummaryService);
    expect(module.get(CLAIM_SUMMARY_GENERATOR)).toBeInstanceOf(
      MockClaimSummaryGenerator,
    );
  } finally {
    await module.close();
  }
});
