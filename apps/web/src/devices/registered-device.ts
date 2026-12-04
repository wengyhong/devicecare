import { z } from 'zod';

const purchaseSchema = z.object({
  id: z.uuid(),
  storeId: z.uuid(),
  purchasedOn: z.iso.date(),
  warrantyMonths: z.number().int().positive().max(2_147_483_647),
});

export const registeredDeviceSchema = z.object({
  id: z.uuid(),
  serialNumber: z
    .string()
    .min(1)
    .max(100)
    .regex(/^[A-Z0-9-]+$/),
  brand: z.string().min(1).max(100),
  modelName: z.string().min(1).max(100),
  purchase: purchaseSchema,
});

export type RegisteredDevice = z.infer<typeof registeredDeviceSchema>;
