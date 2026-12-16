import 'reflect-metadata';
import { describe, expect, it } from '@jest/globals';
import { Test } from '@nestjs/testing';
import { GoogleGenAI } from '@google/genai';
import { AI_CONFIGURATION } from '../src/ai/ai-configuration.js';
import type { AiConfiguration } from '../src/ai/ai-configuration.js';
import {
  GEMINI_CLIENT,
  geminiClientProvider,
} from '../src/ai/gemini-client.provider.js';

describe('Gemini client provider', () => {
  it.each<AiConfiguration>([
    { mode: 'mock' },
    { mode: 'gemini', apiKey: 'fictional-key', model: 'fictional-model' },
  ])('resolves the client for $mode mode', async (configuration) => {
    const module = await Test.createTestingModule({
      providers: [
        { provide: AI_CONFIGURATION, useValue: configuration },
        geminiClientProvider,
      ],
    }).compile();
    try {
      const client = module.get<GoogleGenAI | null>(GEMINI_CLIENT);
      if (configuration.mode === 'mock') expect(client).toBeNull();
      else expect(client).toBeInstanceOf(GoogleGenAI);
    } finally {
      await module.close();
    }
  });
});
