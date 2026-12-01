import { z } from 'zod';

export const supabaseTokenSchema = z.object({
  sub: z.uuid(),
  session_id: z.uuid(),
  role: z.literal('authenticated'),
  is_anonymous: z.literal(false),
  exp: z.number().int().positive(),
  iat: z.number().int().nonnegative(),
});

export type SupabaseTokenClaims = z.infer<typeof supabaseTokenSchema>;
