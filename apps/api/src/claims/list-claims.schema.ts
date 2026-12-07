import { z } from 'zod';
import { ClaimStatus } from '../generated/prisma/enums.js';

export const listClaimsSchema = z.strictObject({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(ClaimStatus).optional(),
});

export type ListClaimsInput = z.infer<typeof listClaimsSchema>;
