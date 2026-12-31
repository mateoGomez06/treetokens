import type { ChildProcess } from 'node:child_process';

import { type ServiceOptions, startService } from './start-service';

/**
 * Starts the real worker with simulated ClimateTrade, email and exchange rate. It only works
 * when a test asks for it (`POST /tasks/sweep`), so it never changes the data of another test.
 */
export async function startWorkerServer(options: ServiceOptions): Promise<ChildProcess> {
  return startService('async-worker', options, {
    APP_STAGE: 'preproduction',
    WORKER_SWEEP_INTERVAL_MS: '0',
    CLIMATETRADE_PROVIDER: 'mock',
    EMAIL_PROVIDER: 'mock',
    FX_PROVIDER: 'mock',
    EMAIL_REDIRECT_TO: 'pruebas@example.com',
  });
}
