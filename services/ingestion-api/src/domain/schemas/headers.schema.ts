import { z } from 'zod';

export const HmacHeadersSchema = z.object({
  apiKey: z.string().trim().min(1, 'X-API-Key header is required').max(64),
  signature: z.string().trim().min(1, 'X-Signature header is required'),
  timestamp: z.string().trim().min(1, 'X-Timestamp header is required'),
});

export type HmacHeaders = z.infer<typeof HmacHeadersSchema>;
