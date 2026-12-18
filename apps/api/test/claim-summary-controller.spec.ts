import 'reflect-metadata';
import { describe, expect, it, jest } from '@jest/globals';
import { ClaimSummaryController } from '../src/ai/claim-summary.controller.js';
import type { AiConfiguration } from '../src/ai/ai-configuration.js';
import type { ClaimSummaryService } from '../src/ai/claim-summary.service.js';
import type { StaffRequest } from '../src/auth/staff-request.js';
import { StaffRole } from '../src/generated/prisma/enums.js';

describe('Claim summary controller', () => {
  it('rejects a missing verified staff context before generating', async () => {
    const generate = jest.fn<ClaimSummaryService['generate']>();
    const controller = new ClaimSummaryController(
      { generate } as unknown as ClaimSummaryService,
      { mode: 'mock' },
    );

    await expect(
      controller.generate('fictional-claim', {} as StaffRequest),
    ).rejects.toMatchObject({ status: 401 });
    expect(generate).not.toHaveBeenCalled();
  });

  it.each<AiConfiguration>([
    { mode: 'mock' },
    { mode: 'gemini', apiKey: 'fictional-key', model: 'fictional-model' },
  ])(
    'forwards verified staff and labels the $mode response without exposing configuration',
    async (configuration) => {
      const summary = {
        overview: 'Mock summary.',
        keyEvents: [],
        outstandingAction: null,
      };
      const generate = jest
        .fn<ClaimSummaryService['generate']>()
        .mockResolvedValue(summary);
      const controller = new ClaimSummaryController(
        { generate } as unknown as ClaimSummaryService,
        configuration,
      );
      const staff = {
        staffId: 'fictional-staff',
        role: StaffRole.ADMIN,
        storeIds: [],
      };

      await expect(
        controller.generate('fictional-claim', {
          staff,
        } as unknown as StaffRequest),
      ).resolves.toEqual({ mode: configuration.mode, summary });
      expect(generate).toHaveBeenCalledWith('fictional-claim', staff);
    },
  );
});
