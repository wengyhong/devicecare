import 'dotenv/config';
import { z } from 'zod';
import { DEFAULT_ATTACHMENT_BUCKET } from './attachments/attachment-policy.js';

export const environmentSchema = z
  .object({
    NODE_ENV: z
      .enum(['development', 'test', 'production'])
      .default('development'),
    HOST: z.string().min(1).default('127.0.0.1'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3001),
    WEB_ORIGIN: z
      .url()
      .refine(
        (value) => ['http:', 'https:'].includes(new URL(value).protocol),
        'Expected an HTTP(S) origin',
      )
      .default('http://127.0.0.1:5173'),

    DATABASE_URL: z
      .url()
      .refine(
        (value) =>
          value.startsWith('postgresql://') || value.startsWith('postgres://'),
        'Expected a PostgreSQL connection URL',
      )
      .optional(),

    SUPABASE_URL: z
      .string()
      .regex(
        /^https:\/\/[a-z0-9]+\.supabase\.co\/?$/,
        'Expected a hosted Supabase HTTPS project URL',
      )
      .transform((value) => value.replace(/\/$/, ''))
      .optional(),

    DEMO_STAFF_AUTH_USER_ID: z.uuid().optional(),

    DEMO_STAFF_STORE_CODE: z.string().trim().min(1).max(20).optional(),

    RETURN_WINDOW_DAYS: z.coerce.number().int().positive().default(14),

    SUPABASE_STORAGE_SECRET_KEY: z
      .string()
      .trim()
      .startsWith('sb_secret_')
      .min('sb_secret_'.length + 1)
      .optional(),

    SUPABASE_STORAGE_BUCKET: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .regex(/^[a-z0-9][a-z0-9-]*$/)
      .default(DEFAULT_ATTACHMENT_BUCKET),

    ASSESSMENT_SLA_HOURS: z.coerce.number().int().min(1).max(8760).default(48),
  })
  .superRefine((environment, context) => {
    if (
      environment.SUPABASE_STORAGE_SECRET_KEY !== undefined &&
      environment.SUPABASE_URL === undefined
    ) {
      context.addIssue({
        code: 'custom',
        path: ['SUPABASE_URL'],
        message: 'Supabase URL is required when Storage is configured',
      });
    }
  });

export type Environment = z.infer<typeof environmentSchema>;

export function readEnvironment(
  input: NodeJS.ProcessEnv = process.env,
): Environment {
  const parsed = environmentSchema.safeParse(input);
  if (!parsed.success) {
    // Report invalid field names, never environment values that could contain secrets.
    throw new Error(
      `Invalid environment configuration: ${parsed.error.issues.map((issue) => issue.path.join('.')).join(', ')}`,
    );
  }
  return parsed.data;
}
