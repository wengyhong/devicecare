import { z } from 'zod';
const schema = z
  .url()
  .refine(
    (value) => ['http:', 'https:'].includes(new URL(value).protocol),
    'API URL must use HTTP or HTTPS',
  );
const result = schema.safeParse(
  import.meta.env.VITE_API_URL ?? 'http://127.0.0.1:3001',
);
export const apiConfiguration = result.success
  ? { valid: true as const, url: result.data.replace(/\/$/, '') }
  : {
      valid: false as const,
      message:
        'VITE_API_URL must be a valid HTTP(S) URL. Update the frontend environment and restart Vite.',
    };
