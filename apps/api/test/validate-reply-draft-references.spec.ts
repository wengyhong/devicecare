import { describe, expect, it } from '@jest/globals';
import type { ReplyDraftContextService } from '../src/ai/reply-draft-context.service.js';
import type { ReplyDraftContent } from '../src/ai/reply-draft.schema.js';
import { validateReplyDraftReferences } from '../src/ai/validate-reply-draft-references.js';
import {
  ClaimHistoryAction,
  ClaimStatus,
  ClaimType,
  DecisionOutcome,
} from '../src/generated/prisma/enums.js';

type Context = Awaited<ReturnType<ReplyDraftContextService['findContext']>>;
type Reference = ReplyDraftContent['references'][number];

describe('Reply-draft reference availability', () => {
  const historyId = '11111111-1111-4111-8111-111111111111';
  const context: Context = {
    id: '22222222-2222-4222-8222-222222222222',
    version: 4,
    type: ClaimType.WARRANTY,
    status: ClaimStatus.DECISION_PENDING,
    assessment: { findings: 'Nothing found' },
    decision: {
      outcome: DecisionOutcome.REJECTION,
      rejectionReason: 'Nothing found',
    },
    history: [
      {
        id: historyId,
        claimVersion: 1,
        action: ClaimHistoryAction.CLAIM_SUBMITTED,
        fromStatus: null,
        toStatus: ClaimStatus.SUBMITTED,
        createdAt: new Date('2026-12-16T00:00:00.000Z'),
        completionDetails: null,
      },
    ],
  };

  function content(...references: Reference[]): ReplyDraftContent {
    return {
      subject: 'Fictional update',
      body: 'Fictional reply for review.',
      references,
    };
  }

  const validReferences: Reference[] = [
    ...(
      [
        'type',
        'status',
        'assessment.findings',
        'decision.outcome',
        'decision.rejectionReason',
      ] as const
    ).map((field) => ({ source: 'claim' as const, field })),
    { source: 'history', historyId },
    ...(
      [
        'return-eligibility',
        'warranty-eligibility',
        'independent-checks-and-human-decisions',
      ] as const
    ).map((sectionId) => ({ source: 'policy' as const, sectionId })),
  ];

  it.each(validReferences)('accepts a supplied reference %j', (reference) => {
    expect(() =>
      validateReplyDraftReferences(content(reference), context),
    ).not.toThrow();
  });

  it('allows basic claim and policy references without an assessment or decision', () => {
    expect(() =>
      validateReplyDraftReferences(
        content(
          { source: 'claim', field: 'status' },
          { source: 'claim', field: 'type' },
          {
            source: 'policy',
            sectionId: 'independent-checks-and-human-decisions',
          },
        ),
        { ...context, assessment: null, decision: null, history: [] },
      ),
    ).not.toThrow();
  });

  it.each([null, { findings: '' }, { findings: ' \t\n ' }])(
    'rejects unavailable assessment findings %j',
    (assessment) => {
      expect(() =>
        validateReplyDraftReferences(
          content({ source: 'claim', field: 'assessment.findings' }),
          { ...context, assessment },
        ),
      ).toThrow('Generated reply contains an unavailable reference');
    },
  );

  it('rejects an outcome reference when no decision is supplied', () => {
    expect(() =>
      validateReplyDraftReferences(
        content({ source: 'claim', field: 'decision.outcome' }),
        { ...context, decision: null },
      ),
    ).toThrow('Generated reply contains an unavailable reference');
  });

  it.each([null, '', ' \t\n '])(
    'rejects an unavailable rejection reason %j',
    (rejectionReason) => {
      expect(() =>
        validateReplyDraftReferences(
          content({ source: 'claim', field: 'decision.rejectionReason' }),
          {
            ...context,
            decision: { outcome: DecisionOutcome.REPAIR, rejectionReason },
          },
        ),
      ).toThrow('Generated reply contains an unavailable reference');
    },
  );

  it('rejects a rejection-reason reference when no decision exists', () => {
    expect(() =>
      validateReplyDraftReferences(
        content({ source: 'claim', field: 'decision.rejectionReason' }),
        { ...context, decision: null },
      ),
    ).toThrow('Generated reply contains an unavailable reference');
  });

  it.each([{ history: [] }, { history: context.history }])(
    'rejects history outside the supplied snapshot',
    ({ history }) => {
      expect(() =>
        validateReplyDraftReferences(
          content({
            source: 'history',
            historyId: '33333333-3333-4333-8333-333333333333',
          }),
          { ...context, history },
        ),
      ).toThrow('Generated reply contains an unavailable reference');
    },
  );

  it('rejects an unavailable reference even when other references are valid', () => {
    expect(() =>
      validateReplyDraftReferences(
        content(...validReferences, {
          source: 'claim',
          field: 'assessment.findings',
        }),
        { ...context, assessment: null },
      ),
    ).toThrow('Generated reply contains an unavailable reference');
  });

  it('returns a safe HTTP 502 error for a structurally valid but unavailable reference', () => {
    try {
      validateReplyDraftReferences(content({ source: 'history', historyId }), {
        ...context,
        history: [],
      });
      throw new Error('Expected reference rejection');
    } catch (error) {
      expect(error).toMatchObject({
        status: 502,
        message: 'Generated reply contains an unavailable reference',
      });
    }
  });
});
