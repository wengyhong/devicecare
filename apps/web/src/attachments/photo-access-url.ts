import { z } from 'zod';

export const photoAccessUrlSchema = z.object({
  url: z.url({ protocol: /^https$/ }),
  expiresInSeconds: z.literal(60),
});

export type PhotoAccessUrl = z.infer<typeof photoAccessUrlSchema>;
