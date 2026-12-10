import { z } from 'zod';

export const CustomerSchema = z
  .object({
    first_name: z.string().trim().min(1, 'first_name is required').max(120),
    last_name: z.string().trim().min(1, 'last_name is required').max(120),
    email: z.string().trim().email('email must be a valid email address').max(255),
    country: z
      .string()
      .trim()
      .regex(/^[A-Za-z]{2}$/, 'country must be a 2-letter ISO-3166-1 alpha-2 code')
      .transform((val) => val.toUpperCase())
      .optional(),
  })
  .strict();

export const CompensationRequestSchema = z
  .object({
    external_order_id: z
      .string()
      .trim()
      .min(1, 'external_order_id is required')
      .max(100, 'external_order_id must be at most 100 characters'),
    amount_customer_cop: z
      .number()
      .int('amount_customer_cop must be an integer')
      .min(1, 'amount_customer_cop must be >= 1'),
    bonos_quantity: z
      .number()
      .int('bonos_quantity must be an integer')
      .min(1, 'bonos_quantity must be >= 1')
      .max(100000, 'bonos_quantity exceeds maximum allowed per order')
      .default(1),
    certificate_language: z.enum(['es', 'en']).default('es'),
    customer: CustomerSchema,
  })
  .strict();

export const ExternalOrderIdParamSchema = z
  .object({
    external_order_id: z
      .string()
      .trim()
      .min(1, 'external_order_id is required')
      .max(100, 'external_order_id must be at most 100 characters'),
  })
  .strict();

export type ValidatedCompensationRequest = z.infer<typeof CompensationRequestSchema>;
export type ValidatedExternalOrderIdParam = z.infer<typeof ExternalOrderIdParamSchema>;
