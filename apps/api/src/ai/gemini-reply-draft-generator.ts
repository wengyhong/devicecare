import {
  BadGatewayException,
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { GoogleGenAI } from '@google/genai';
import { ZodError } from 'zod';
import { AI_CONFIGURATION } from './ai-configuration.js';
import type { AiConfiguration } from './ai-configuration.js';
import { GEMINI_CLIENT } from './gemini-client.provider.js';
import type {
  ReplyDraftContext,
  ReplyDraftGenerator,
} from './reply-draft-generator.js';
import { REPLY_DRAFT_POLICY } from './reply-draft-policy.js';
import { REPLY_DRAFT_INSTRUCTIONS } from './reply-draft-prompt.js';
import {
  replyDraftContentJsonSchema,
  replyDraftContentSchema,
} from './reply-draft.schema.js';
import type { ReplyDraftContent } from './reply-draft.schema.js';

@Injectable()
export class GeminiReplyDraftGenerator implements ReplyDraftGenerator {
  private readonly logger = new Logger(GeminiReplyDraftGenerator.name);

  constructor(
    @Inject(GEMINI_CLIENT) private readonly client: GoogleGenAI | null,
    @Inject(AI_CONFIGURATION) private readonly configuration: AiConfiguration,
  ) {}

  async generate(context: ReplyDraftContext): Promise<ReplyDraftContent> {
    if (!this.client || this.configuration.mode !== 'gemini') {
      throw new ServiceUnavailableException(
        'Gemini generation is not configured',
      );
    }

    let stage = 'provider_request';

    try {
      const interaction = await this.client.interactions.create(
        {
          model: this.configuration.model,
          system_instruction: REPLY_DRAFT_INSTRUCTIONS,
          input: JSON.stringify({ claim: context, policy: REPLY_DRAFT_POLICY }),
          store: false,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: replyDraftContentJsonSchema,
          },
        },
        { timeout_ms: 10_000 },
      );

      stage = 'output_check';
      if (!interaction.output_text) {
        throw new BadGatewayException('Gemini returned no customer reply');
      }

      stage = 'json_parse';
      const parsed: unknown = JSON.parse(interaction.output_text);
      stage = 'validation';
      return replyDraftContentSchema.parse(parsed);
    } catch (error: unknown) {
      let providerStatus: number | undefined;

      if (
        stage === 'provider_request' &&
        typeof error === 'object' &&
        error !== null &&
        'status' in error &&
        typeof error.status === 'number'
      ) {
        providerStatus = error.status;
      }

      this.logger.warn({
        event: 'reply_generation_failed',
        stage,
        providerStatus,
        validationIssues:
          error instanceof ZodError
            ? error.issues.map((issue) => ({
                code: issue.code,
                path: issue.path,
              }))
            : undefined,
      });

      throw new BadGatewayException(
        'Unable to generate a customer reply. Please try again.',
      );
    }
  }
}
