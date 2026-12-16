import { test, expect } from './helpers/auth-mock.js';

test('accepts labelled mock and Gemini summaries and rejects invalid output', async ({
  page,
}) => {
  await page.goto('/');
  const results = await page.evaluate(async () => {
    const path = '/src/ai/claim-summary.ts';
    const { claimSummaryResponseSchema } = await import(path);
    const summary = {
      overview: ' Mock summary. ',
      keyEvents: [],
      outstandingAction: null,
    };
    const values = [
      { mode: 'mock', summary },
      { mode: 'gemini', summary },
      {
        mode: 'mock',
        summary: { ...summary, outstandingAction: ' Await assessment. ' },
      },
      { summary },
      { mode: 'live', summary },
      { mode: 'mock', summary: { ...summary, overview: ' ' } },
      {
        mode: 'mock',
        summary: { ...summary, keyEvents: Array(6).fill('Event') },
      },
      { mode: 'mock', summary: { ...summary, outstandingAction: '' } },
      { mode: 'mock', summary: { ...summary, status: 'RESOLVED' } },
    ];
    return values.map((value) => {
      const parsed = claimSummaryResponseSchema.safeParse(value);
      return parsed.success ? parsed.data : null;
    });
  });
  expect(results).toEqual([
    {
      mode: 'mock',
      summary: {
        overview: 'Mock summary.',
        keyEvents: [],
        outstandingAction: null,
      },
    },
    {
      mode: 'gemini',
      summary: {
        overview: 'Mock summary.',
        keyEvents: [],
        outstandingAction: null,
      },
    },
    {
      mode: 'mock',
      summary: {
        overview: 'Mock summary.',
        keyEvents: [],
        outstandingAction: 'Await assessment.',
      },
    },
    null,
    null,
    null,
    null,
    null,
    null,
  ]);
});
