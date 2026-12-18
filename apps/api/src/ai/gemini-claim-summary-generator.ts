import {
  BadGatewayException,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { GoogleGenAI } from '@google/genai';
import { AI_CONFIGURATION } from './ai-configuration.js';
import type { AiConfiguration } from './ai-configuration.js';
import type {
  ClaimSummaryContext,
  ClaimSummaryGenerator,
} from './claim-summary-generator.js';
import { CLAIM_SUMMARY_INSTRUCTIONS } from './claim-summary-prompt.js';
import {
  claimSummaryJsonSchema,
  claimSummarySchema,
} from './claim-summary.schema.js';
import type { ClaimSummary } from './claim-summary.schema.js';
import { GEMINI_CLIENT } from './gemini-client.provider.js';

@Injectable()
export class GeminiClaimSummaryGenerator implements ClaimSummaryGenerator {
  constructor(
    @Inject(GEMINI_CLIENT) private readonly client: GoogleGenAI | null,
    @Inject(AI_CONFIGURATION) private readonly configuration: AiConfiguration,
  ) {}

  async generate(context: ClaimSummaryContext): Promise<ClaimSummary> {
    if (!this.client || this.configuration.mode !== 'gemini') {
      throw new ServiceUnavailableException(
        'Gemini generation is not configured',
      );
    }

    try {
      const interaction = await this.client.interactions.create(
        {
          model: this.configuration.model,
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

      if (!interaction.output_text) {
        throw new BadGatewayException('Gemini returned no summary');
      }

      const parsed: unknown = JSON.parse(interaction.output_text);
      return claimSummarySchema.parse(parsed);
    } catch {
      throw new BadGatewayException(
        'Unable to generate a claim summary. Please try again.',
      );
    }
  }
}
