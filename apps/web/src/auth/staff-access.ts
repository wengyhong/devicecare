import z from 'zod';

export const staffAccessSchema = z.object({
  staffId: z.uuid(),
  role: z.enum(['STORE_STAFF', 'WAREHOUSE_STAFF', 'SUPPORT_STAFF', 'ADMIN']),
  storeIds: z.array(z.uuid()),
});

export type StaffAccess = z.infer<typeof staffAccessSchema>;
