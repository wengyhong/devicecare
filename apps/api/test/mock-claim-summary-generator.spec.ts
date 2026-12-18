import 'reflect-metadata';
import { describe, expect, it } from '@jest/globals';
import type { ClaimSummaryContext } from '../src/ai/claim-summary-generator.js';
import { MockClaimSummaryGenerator } from '../src/ai/mock-claim-summary-generator.js';
import { claimSummarySchema } from '../src/ai/claim-summary.schema.js';
import {
  ClaimHistoryAction,
  ClaimStatus,
} from '../src/generated/prisma/enums.js';

describe('Mock claim summary generator', () => {
  const generator = new MockClaimSummaryGenerator();
  const context: ClaimSummaryContext = {
    status: ClaimStatus.SUBMITTED,
    assessment: null,
    decision: null,
    history: [],
  };

  it.each([
    [ClaimStatus.SUBMITTED, 'Submitted', 'Await warehouse assessment.'],
    [ClaimStatus.ASSESSMENT, 'Assessment', 'Complete the assessment.'],
    [
      ClaimStatus.DECISION_PENDING,
      'Decision pending',
      'Record an authorised decision.',
    ],
    [
      ClaimStatus.ACTION_IN_PROGRESS,
      'Action in progress',
      'Complete the recorded action.',
    ],
    [ClaimStatus.RESOLVED, 'Resolved', null],
  ] as const)(
    'generates a schema-valid summary for %s',
    async (status, label, action) => {
      const result = await generator.generate({ ...context, status });
      expect(result).toEqual({
        overview: `Mock summary. Current status: ${label}.`,
        keyEvents: [],
        outstandingAction: action,
      });
      expect(claimSummarySchema.safeParse(result).success).toBe(true);
    },
  );

  it('includes only the newest five events with UTC timestamps and preserves the input', async () => {
    const input: ClaimSummaryContext = {
      ...context,
      history: Array.from({ length: 7 }, (_, index) => ({
        action: ClaimHistoryAction.ASSESSOR_ASSIGNED,
        fromStatus: ClaimStatus.SUBMITTED,
        toStatus: ClaimStatus.SUBMITTED,
        createdAt: new Date(
          `2026-12-${String(15 - index).padStart(2, '0')}T12:00:00+08:00`,
        ),
      })),
    };
    const before = structuredClone(input);
    const result = await generator.generate(input);
    expect(result.keyEvents).toHaveLength(5);
    expect(result.keyEvents[0]).toBe(
      '2026-12-15T04:00:00.000Z — ASSESSOR_ASSIGNED: Submitted.',
    );
    expect(result.keyEvents[4]).toBe(
      '2026-12-11T04:00:00.000Z — ASSESSOR_ASSIGNED: Submitted.',
    );
    expect(input).toEqual(before);
    await expect(generator.generate(input)).resolves.toEqual(result);
  });
});
