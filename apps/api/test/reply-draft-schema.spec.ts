import { describe, expect, it } from '@jest/globals';
import {
  replyDraftContentSchema,
  replyDraftReferenceSchema,
} from '../src/ai/reply-draft.schema.js';

describe('Generated reply-draft content', () => {
  const content = {
    subject: ' Fictional claim update ',
    body: ' Your claim is awaiting assessment. ',
    references: [{ source: 'claim', field: 'status' }],
  };

  it('trims subject and body while preserving structured references', () => {
    expect(replyDraftContentSchema.parse(content)).toEqual({
      subject: 'Fictional claim update',
      body: 'Your claim is awaiting assessment.',
      references: content.references,
    });
  });

  it.each([
    'type',
    'status',
    'assessment.findings',
    'decision.outcome',
    'decision.rejectionReason',
  ])('accepts the claim field %s', (field) => {
    expect(
      replyDraftReferenceSchema.safeParse({ source: 'claim', field }).success,
    ).toBe(true);
  });

  it('accepts a history reference with a UUID', () => {
    const reference = {
      source: 'history',
      historyId: '11111111-1111-4111-8111-111111111111',
    };
    expect(replyDraftReferenceSchema.parse(reference)).toEqual(reference);
  });

  it.each([
    'return-eligibility',
    'warranty-eligibility',
    'independent-checks-and-human-decisions',
  ])('accepts policy section %s', (sectionId) => {
    expect(
      replyDraftReferenceSchema.safeParse({ source: 'policy', sectionId })
        .success,
    ).toBe(true);
  });

  it.each([
    { source: 'claim', field: 'decision.refundAmount' },
    { source: 'claim' },
    { source: 'claim', field: 'status', historyId: 'unexpected' },
    { source: 'history', historyId: 'invalid-id' },
    { source: 'history' },
    {
      source: 'history',
      historyId: '11111111-1111-4111-8111-111111111111',
      field: 'status',
    },
    { source: 'policy', sectionId: 'invented-policy' },
    { source: 'policy' },
    {
      source: 'policy',
      sectionId: 'return-eligibility',
      url: 'https://example.com',
    },
    { source: 'external', field: 'status' },
    { field: 'status' },
    null,
  ])('rejects invalid reference %j', (reference) => {
    expect(replyDraftReferenceSchema.safeParse(reference).success).toBe(false);
  });

  it.each(['subject', 'body'] as const)(
    'enforces %s boundaries after trimming',
    (field) => {
      const limit = field === 'subject' ? 200 : 6000;
      for (const value of ['', ' \t\n ', 'A'.repeat(limit + 1), null, 123]) {
        expect(
          replyDraftContentSchema.safeParse({ ...content, [field]: value })
            .success,
        ).toBe(false);
      }
      expect(
        replyDraftContentSchema.safeParse({ ...content, [field]: 'A' }).success,
      ).toBe(true);
      expect(
        replyDraftContentSchema.safeParse({
          ...content,
          [field]: ` ${'A'.repeat(limit)} `,
        }).success,
      ).toBe(true);
    },
  );

  it('requires between one and twenty valid references', () => {
    expect(
      replyDraftContentSchema.safeParse({ ...content, references: [] }).success,
    ).toBe(false);
    expect(
      replyDraftContentSchema.safeParse({
        ...content,
        references: Array(20).fill(content.references[0]),
      }).success,
    ).toBe(true);
    expect(
      replyDraftContentSchema.safeParse({
        ...content,
        references: Array(21).fill(content.references[0]),
      }).success,
    ).toBe(false);
    expect(
      replyDraftContentSchema.safeParse({
        ...content,
        references: [{ source: 'claim', field: 'invented' }],
      }).success,
    ).toBe(false);
  });

  it.each([
    'reviewStatus',
    'generatedById',
    'reviewedById',
    'mode',
    'claimVersion',
  ])('rejects server-owned field %s in generated content', (field) => {
    expect(
      replyDraftContentSchema.safeParse({ ...content, [field]: 'unexpected' })
        .success,
    ).toBe(false);
  });

  it.each(['subject', 'body', 'references'])('requires %s', (field) => {
    const missing: Record<string, unknown> = { ...content };
    delete missing[field];
    expect(replyDraftContentSchema.safeParse(missing).success).toBe(false);
  });
});
