import { FactoryProvider } from '@nestjs/common';
import { AI_CONFIGURATION, AiConfiguration } from './ai-configuration.js';
import { GoogleGenAI } from '@google/genai';

export const GEMINI_CLIENT = Symbol('GEMINI_CLIENT');

export const geminiClientProvider: FactoryProvider<GoogleGenAI | null> = {
  provide: GEMINI_CLIENT,
  inject: [AI_CONFIGURATION],
  useFactory: (configuration: AiConfiguration) => {
    if (configuration.mode === 'mock') return null;

    return new GoogleGenAI({
      apiKey: configuration.apiKey,
      httpOptions: {
        timeout: 10_000,
      },
    });
  },
};
