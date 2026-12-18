import 'reflect-metadata';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import {
  BadGatewayException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { GoogleGenAI } from '@google/genai';
import type { AiConfiguration } from '../src/ai/ai-configuration.js';
import type { ClaimSummaryContext } from '../src/ai/claim-summary-generator.js';
import { CLAIM_SUMMARY_INSTRUCTIONS } from '../src/ai/claim-summary-prompt.js';
import { claimSummaryJsonSchema } from '../src/ai/claim-summary.schema.js';
import { GeminiClaimSummaryGenerator } from '../src/ai/gemini-claim-summary-generator.js';
import { ClaimStatus } from '../src/generated/prisma/enums.js';

describe('Gemini claim summary generator', () => {
  const configuration: AiConfiguration = {
    mode: 'gemini',
    apiKey: 'fictional-key',
    model: 'fictional-model',
  };
  const context: ClaimSummaryContext = {
    status: ClaimStatus.SUBMITTED,
    assessment: null,
    decision: null,
    history: [],
  };
  const summary = {
    overview: 'Claim submitted.',
    keyEvents: [],
    outstandingAction: 'Await warehouse assessment.',
  };
  const create =
    jest.fn<(...args: unknown[]) => Promise<{ output_text?: string }>>();
  const client = { interactions: { create } } as unknown as GoogleGenAI;
  const generator = new GeminiClaimSummaryGenerator(client, configuration);

  beforeEach(() => {
    create
      .mockReset()
      .mockResolvedValue({ output_text: JSON.stringify(summary) });
  });

  it('sends the selected facts separately from instructions with schema and timeout', async () => {
    await expect(generator.generate(context)).resolves.toEqual(summary);
    expect(create).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledWith(
      {
        model: configuration.model,
        system_instruction: CLAIM_SUMMARY_INSTRUCTIONS,
        input: JSON.stringify(context),
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: claimSummaryJsonSchema,
        },
      },
      { timeout_ms: 10_000 },
    );
  });

  it('rejects a missing client without calling the provider', async () => {
    const unavailable = new GeminiClaimSummaryGenerator(null, configuration);
    await expect(unavailable.generate(context)).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    await expect(unavailable.generate(context)).rejects.toMatchObject({
      status: 503,
    });
    expect(create).not.toHaveBeenCalled();
  });

  it('rejects mock configuration without calling the provider', async () => {
    const unavailable = new GeminiClaimSummaryGenerator(client, {
      mode: 'mock',
    });
    await expect(unavailable.generate(context)).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    await expect(unavailable.generate(context)).rejects.toMatchObject({
      status: 503,
    });
    expect(create).not.toHaveBeenCalled();
  });

  it.each([undefined, ''])(
    'rejects missing output (%s)',
    async (output_text) => {
      create.mockResolvedValue(
        output_text === undefined ? {} : { output_text },
      );
      await expect(generator.generate(context)).rejects.toBeInstanceOf(
        BadGatewayException,
      );
      await expect(generator.generate(context)).rejects.toMatchObject({
        status: 502,
        message: 'Unable to generate a claim summary. Please try again.',
      });
    },
  );

  it('rejects malformed JSON', async () => {
    create.mockResolvedValue({ output_text: 'not JSON' });
    await expect(generator.generate(context)).rejects.toBeInstanceOf(
      BadGatewayException,
    );
  });

  it('rejects JSON that violates the summary contract', async () => {
    create.mockResolvedValue({
      output_text: JSON.stringify({ ...summary, overview: '' }),
    });
    await expect(generator.generate(context)).rejects.toMatchObject({
      status: 502,
      message: 'Unable to generate a claim summary. Please try again.',
    });
  });

  it('validates and trims the generated summary', async () => {
    create.mockResolvedValue({
      output_text: JSON.stringify({
        ...summary,
        overview: '  Claim submitted.  ',
      }),
    });
    await expect(generator.generate(context)).resolves.toEqual(summary);
  });

  it('hides provider details and returns 502 without retrying in application code', async () => {
    const failure = new Error('Fictional provider failure');
    create.mockRejectedValue(failure);
    await expect(generator.generate(context)).rejects.toMatchObject({
      status: 502,
      message: 'Unable to generate a claim summary. Please try again.',
    });
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('translates a provider timeout into the same safe 502 response', async () => {
    create.mockRejectedValue(
      new DOMException('Fictional timeout details', 'TimeoutError'),
    );
    await expect(generator.generate(context)).rejects.toMatchObject({
      status: 502,
      message: 'Unable to generate a claim summary. Please try again.',
    });
    expect(create).toHaveBeenCalledTimes(1);
  });
});
