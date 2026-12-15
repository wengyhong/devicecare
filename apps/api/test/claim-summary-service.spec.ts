import 'reflect-metadata';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { NotFoundException } from '@nestjs/common';
import type { ClaimSummaryContextService } from '../src/ai/claim-summary-context.service.js';
import type { ClaimSummaryGenerator } from '../src/ai/claim-summary-generator.js';
import { ClaimSummaryService } from '../src/ai/claim-summary.service.js';
import type { StaffAccess } from '../src/auth/staff-access.service.js';
import { ClaimStatus, StaffRole } from '../src/generated/prisma/enums.js';

describe('Authorised claim summary generation', () => {
  const claimId = '11111111-1111-4111-8111-111111111111';
  const staff: StaffAccess = {
    staffId: '22222222-2222-4222-8222-222222222222',
    role: StaffRole.ADMIN,
    storeIds: [],
  };
  const context = {
    status: ClaimStatus.SUBMITTED,
    assessment: null,
    decision: null,
    history: [],
  };
  const summary = {
    overview: 'Mock summary.',
    keyEvents: [],
    outstandingAction: null,
  };
  const findContext = jest.fn<ClaimSummaryContextService['findContext']>();
  const generate = jest.fn<ClaimSummaryGenerator['generate']>();
  const service = new ClaimSummaryService(
    { findContext } as unknown as ClaimSummaryContextService,
    { generate },
  );

  beforeEach(() => {
    findContext.mockReset().mockResolvedValue(context);
    generate.mockReset().mockResolvedValue(summary);
  });

  it('waits for the scoped lookup before passing the selected context to the generator', async () => {
    let release!: (value: typeof context) => void;
    findContext.mockReturnValueOnce(
      new Promise((resolve) => {
        release = resolve;
      }),
    );
    const pending = service.generate(claimId, staff);
    expect(findContext).toHaveBeenCalledWith(claimId, staff);
    expect(generate).not.toHaveBeenCalled();
    release(context);
    await expect(pending).resolves.toEqual(summary);
    expect(generate).toHaveBeenCalledTimes(1);
    expect(generate).toHaveBeenCalledWith(context);
  });

  it('does not call the generator when the claim is missing or inaccessible', async () => {
    const failure = new NotFoundException('Claim not found');
    findContext.mockRejectedValue(failure);
    await expect(service.generate(claimId, staff)).rejects.toBe(failure);
    expect(generate).not.toHaveBeenCalled();
  });

  it('validates and trims generator output at runtime', async () => {
    generate.mockResolvedValue({ ...summary, overview: '  Mock summary.  ' });
    await expect(service.generate(claimId, staff)).resolves.toEqual(summary);
    generate.mockResolvedValue({ ...summary, overview: '' });
    await expect(service.generate(claimId, staff)).rejects.toMatchObject({
      name: 'ZodError',
    });
  });

  it('propagates generator failures without a partial summary', async () => {
    const failure = new Error('Fictional provider failure');
    generate.mockRejectedValue(failure);
    await expect(service.generate(claimId, staff)).rejects.toBe(failure);
  });
});
