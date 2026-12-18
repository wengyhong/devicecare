import { describe, expect, it } from '@jest/globals';
import { updateReplyDraftSchema } from '../src/ai/update-reply-draft.schema.js';

describe('Reply-draft edit request', () => {
  const input = {
    subject: ' Claim update ',
    body: ' Your claim is awaiting a decision. ',
    references: [{ source: 'claim', field: 'status' }],
    expectedVersion: 1,
  };

  it('accepts complete edited content and trims text', () => {
    expect(updateReplyDraftSchema.parse(input)).toEqual({
      ...input,
      subject: 'Claim update',
      body: 'Your claim is awaiting a decision.',
    });
  });

  it.each([undefined, null, 0, -1, 1.5, '1'])(
    'rejects invalid expectedVersion %j',
    (expectedVersion) => {
      expect(
        updateReplyDraftSchema.safeParse({ ...input, expectedVersion }).success,
      ).toBe(false);
    },
  );

  it.each(['subject', 'body', 'references'])(
    'requires the complete content including %s',
    (field) => {
      const missing: Record<string, unknown> = { ...input };
      delete missing[field];
      expect(updateReplyDraftSchema.safeParse(missing).success).toBe(false);
    },
  );

  it.each([
    { subject: ' ' },
    { subject: 'S'.repeat(201) },
    { body: ' ' },
    { body: 'B'.repeat(6001) },
    { references: [] },
    { references: [{ source: 'claim', field: 'invented' }] },
    { references: Array(21).fill(input.references[0]) },
  ])('retains content validation for %j', (invalid) => {
    expect(
      updateReplyDraftSchema.safeParse({ ...input, ...invalid }).success,
    ).toBe(false);
  });

  it.each([
    'reviewStatus',
    'reviewedById',
    'reviewedAt',
    'generatedById',
    'mode',
    'claimVersion',
    'version',
  ])('rejects server-owned field %s', (field) => {
    expect(
      updateReplyDraftSchema.safeParse({ ...input, [field]: 'unexpected' })
        .success,
    ).toBe(false);
  });
});
