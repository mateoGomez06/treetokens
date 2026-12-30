import { z } from 'zod';

export const CompensationRequestedEventSchema = z
  .object({
    compensation_id: z.string().uuid(),
    merchant_id: z.string().uuid(),
    is_test: z.boolean(),
    external_order_id: z.string().min(1).max(100),
  })
  .strict();

export type CompensationRequestedEvent = z.infer<typeof CompensationRequestedEventSchema>;

/** Google owns this envelope and may add fields, so unknown ones are ignored, not rejected. */
const PubSubEnvelopeSchema = z.object({
  message: z.object({
    data: z.string().min(1),
    messageId: z.string().optional(),
  }),
});

export type ParsedNotice =
  | { readonly ok: true; readonly messageId: string | null; readonly event: CompensationRequestedEvent }
  | { readonly ok: false; readonly messageId: string | null; readonly reason: string };

function describeIssues(error: z.ZodError): string {
  return error.issues
    .map((issue) => `${issue.path.join('.') || 'body'}: ${issue.message}`)
    .join('; ');
}

export function parseNotice(body: unknown): ParsedNotice {
  const envelope = PubSubEnvelopeSchema.safeParse(body);
  if (!envelope.success) {
    return { ok: false, messageId: null, reason: describeIssues(envelope.error) };
  }

  const messageId = envelope.data.message.messageId ?? null;
  let decoded: unknown;
  try {
    decoded = JSON.parse(Buffer.from(envelope.data.message.data, 'base64').toString('utf8'));
  } catch {
    return { ok: false, messageId, reason: 'message.data is not base64-encoded JSON' };
  }

  const event = CompensationRequestedEventSchema.safeParse(decoded);
  return event.success
    ? { ok: true, messageId, event: event.data }
    : { ok: false, messageId, reason: describeIssues(event.error) };
}
