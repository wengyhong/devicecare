import { describe, expect, it } from '@jest/globals';
import { getAiConfiguration } from '../src/ai/get-ai-configuration.js';
import { readEnvironment } from '../src/config.js';

describe('AI configuration mapping', () => {
  it('returns mock mode without exposing any configured provider credentials', () => {
    const environment = readEnvironment({
      GEMINI_API_KEY: 'fictional-key',
      AI_MODEL: 'fictional-model',
    });
    expect(getAiConfiguration(environment)).toEqual({ mode: 'mock' });
  });

  it('maps validated Gemini settings', () => {
    const environment = readEnvironment({
      AI_MODE: 'gemini',
      GEMINI_API_KEY: 'fictional-key',
      AI_MODEL: 'fictional-model',
    });
    expect(getAiConfiguration(environment)).toEqual({
      mode: 'gemini',
      apiKey: 'fictional-key',
      model: 'fictional-model',
    });
  });

  it.each([
    { GEMINI_API_KEY: undefined, AI_MODEL: 'fictional-model' },
    { GEMINI_API_KEY: 'fictional-private-key', AI_MODEL: undefined },
  ])('defensively rejects missing Gemini settings %#', (settings) => {
    const environment = {
      ...readEnvironment({}),
      AI_MODE: 'gemini' as const,
      ...settings,
    };
    expect(() => getAiConfiguration(environment)).toThrow(
      'Gemini configuration requires an API key and model',
    );
  });
});
