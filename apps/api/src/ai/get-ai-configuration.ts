import type { Environment } from '../config.js';
import type { AiConfiguration } from './ai-configuration.js';

export function getAiConfiguration(environment: Environment): AiConfiguration {
  if (environment.AI_MODE === 'mock') return { mode: 'mock' };

  const apiKey = environment.GEMINI_API_KEY;
  const model = environment.AI_MODEL;
  if (!apiKey || !model) {
    throw new Error('Gemini configuration requires an API key and model');
  }

  return { mode: 'gemini', apiKey, model };
}
