import { test, expect } from './helpers/auth-mock.js';

test('validates saved reply drafts, source references, metadata, and list bounds in the browser', async ({
  page,
}) => {
  await page.goto('/');
  const results = await page.evaluate(async () => {
    const path = '/src/ai/reply-draft.ts';
    const { replyDraftSchema, replyDraftListSchema } = await import(path);
    const id = '11111111-1111-4111-8111-111111111111';
    const draft = {
      id,
      claimId: id,
      generatedById: id,
      reviewedById: null,
      subject: ' Claim update ',
      body: ' Your claim awaits a decision. ',
      references: [
        { source: 'claim', field: 'status' },
        { source: 'history', historyId: id },
        {
          source: 'policy',
          sectionId: 'independent-checks-and-human-decisions',
        },
      ],
      reviewStatus: 'PENDING_REVIEW',
      claimVersion: 4,
      version: 1,
      mode: 'gemini',
      providerModel: 'fictional-model',
      promptVersion: 'reply-draft-v3',
      policyVersion: 'devicecare-sample-v1',
      reviewedAt: null,
      createdAt: '2026-12-16T00:00:00.000Z',
      updatedAt: '2026-12-16T00:00:00.000Z',
      isOutdated: false,
    };
    const parsed = replyDraftSchema.parse(draft);
    const valid = [
      draft,
      { ...draft, mode: 'mock', providerModel: null },
      {
        ...draft,
        reviewStatus: 'REVIEWED',
        reviewedById: id,
        reviewedAt: '2026-12-16T01:00:00.000Z',
        isOutdated: true,
      },
    ];
    const invalid = [
      { id: 'invalid' },
      { reviewedById: 'invalid' },
      { reviewStatus: 'APPROVED' },
      { claimVersion: 0 },
      { version: -1 },
      { mode: 'unknown' },
      { providerModel: '' },
      { promptVersion: '' },
      { policyVersion: '' },
      { reviewedAt: 'yesterday' },
      { createdAt: '2026-12-16' },
      { updatedAt: 'invalid' },
      { isOutdated: 'false' },
      { isOutdated: undefined },
      { subject: ' ' },
      { subject: 'S'.repeat(201) },
      { body: ' ' },
      { body: 'B'.repeat(6001) },
      { references: [] },
      { references: Array(21).fill(draft.references[0]) },
      { references: [{ source: 'claim', field: 'invented' }] },
      { references: [{ source: 'history', historyId: 'invalid' }] },
      { references: [{ source: 'policy', sectionId: 'invented' }] },
      {
        references: [
          { source: 'claim', field: 'status', explanation: 'unexpected' },
        ],
      },
    ];
    return {
      trimmed: { subject: parsed.subject, body: parsed.body },
      valid: valid.map((value) => replyDraftSchema.safeParse(value).success),
      invalid: invalid.map(
        (value) => replyDraftSchema.safeParse({ ...draft, ...value }).success,
      ),
      lists: [
        [],
        [draft],
        Array(20).fill(draft),
        Array(21).fill(draft),
        [draft, { ...draft, version: 0 }],
      ].map((value) => replyDraftListSchema.safeParse(value).success),
    };
  });
  expect(results.trimmed).toEqual({
    subject: 'Claim update',
    body: 'Your claim awaits a decision.',
  });
  expect(results.valid).toEqual([true, true, true]);
  expect(results.invalid).toEqual(Array(24).fill(false));
  expect(results.lists).toEqual([true, true, true, false, false]);
});
