import { z } from 'zod';

export const registerDeviceSchema = z.strictObject({
  storeId: z.uuid(),
  serialNumber: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .regex(/^[A-Za-z0-9-]+$/)
    .toUpperCase(),
  brand: z.string().trim().min(1).max(100),
  modelName: z.string().trim().min(1).max(100),
  purchasedOn: z.iso.date(),
  warrantyMonths: z.number().int().positive().max(2_147_483_647),
});

export type RegisterDeviceInput = z.infer<typeof registerDeviceSchema>;
