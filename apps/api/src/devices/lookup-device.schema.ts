import { z } from 'zod';

export const lookupDeviceSchema = z.strictObject({
  serialNumber: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .regex(/^[A-Za-z0-9-]+$/)
    .toUpperCase(),
});

export type LookupDeviceInput = z.infer<typeof lookupDeviceSchema>;
