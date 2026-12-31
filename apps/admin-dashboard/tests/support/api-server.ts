import type { ChildProcess } from 'node:child_process';
import { createHmac } from 'node:crypto';

import type { ApiCredential } from '../../src/server/application/api-credential';
import { type ServiceOptions, startService } from './start-service';

/** The panel encrypts with it and the API decrypts with it. It only protects test databases. */
export const TEST_ENCRYPTION_KEY = '0f'.repeat(32);

const PATH = '/v1/compensations';

/** Starts the real Ingestion API. Its orders wait in the database: no worker is notified. */
export async function startApiServer(options: ServiceOptions): Promise<ChildProcess> {
  return startService('ingestion-api', options, {
    NODE_ENV: 'test',
    SECRET_DECRYPTOR_PROVIDER: 'local',
    LOCAL_ENCRYPTION_KEY: TEST_ENCRYPTION_KEY,
    EVENT_PUBLISHER_PROVIDER: 'local',
  });
}

/** Sends an order the way a shop does, with its key and its secret. Returns the HTTP status. */
export async function sendOrder(
  port: number,
  { apiKey, secret }: Pick<ApiCredential, 'apiKey' | 'secret'>,
  externalOrderId: string,
): Promise<number> {
  const body = JSON.stringify({
    external_order_id: externalOrderId,
    amount_customer_cop: 2000,
    bonos_quantity: 2,
    customer: { first_name: 'María', last_name: 'Gómez', email: 'comprador@example.com' },
  });
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = createHmac('sha256', secret)
    .update(`${timestamp}.POST.${PATH}.${body}`)
    .digest('hex');
  const response = await fetch(`http://localhost:${port}${PATH}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-API-Key': apiKey,
      'X-Timestamp': timestamp,
      'X-Signature': signature,
    },
    body,
  });
  return response.status;
}
