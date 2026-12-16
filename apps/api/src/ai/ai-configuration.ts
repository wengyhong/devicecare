export type AiConfiguration =
  | { mode: 'mock' }
  | {
      mode: 'gemini';
      apiKey: string;
      model: string;
    };

export const AI_CONFIGURATION = Symbol('AI_CONFIGURATION');
