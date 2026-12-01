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

const authSchema = z.object({
  url: z
    .string()
    .regex(/^https:\/\/[a-z0-9]+\.supabase\.co\/?$/)
    .transform((value) => value.replace(/\/$/, '')),
  publishableKey: z.string().regex(/^sb_publishable_.+$/),
});

const authResult = authSchema.safeParse({
  url: import.meta.env.VITE_SUPABASE_URL,
  publishableKey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
});

export const authConfiguration = authResult.success
  ? { valid: true as const, ...authResult.data }
  : {
      valid: false as const,
      message:
        'VITE_SUPABASE_URL must be a hosted Supabase HTTPS URL and VITE_SUPABASE_PUBLISHABLE_KEY must be a publishable key. Update the frontend environment and restart Vite.',
    };
