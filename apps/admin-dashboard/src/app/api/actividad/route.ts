import { recordActivity } from '@/server/session';

/** The browser calls it when the person moves around the panel, never on automatic refreshes. */
export async function POST(): Promise<Response> {
  await recordActivity();
  return new Response(null, { status: 204 });
}
