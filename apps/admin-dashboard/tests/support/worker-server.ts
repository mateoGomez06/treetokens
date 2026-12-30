import { type ChildProcess, spawn, type SpawnOptions } from 'node:child_process';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const WORKER_DIR = join(__dirname, '../../../../services/async-worker');

export interface WorkerServerOptions {
  readonly databaseUrl: string;
  readonly port: number;
  readonly stdio: SpawnOptions['stdio'];
}

/**
 * Starts the real worker with simulated ClimateTrade, email and exchange rate. It only works
 * when a test asks for it (`POST /tasks/sweep`), so it never changes the data of another test.
 */
export async function startWorkerServer(options: WorkerServerOptions): Promise<ChildProcess> {
  const worker = spawn(process.execPath, ['--import', 'tsx', 'src/infrastructure/main.ts'], {
    cwd: WORKER_DIR,
    stdio: options.stdio,
    env: {
      ...process.env,
      APP_STAGE: 'preproduction',
      HOST: 'localhost',
      PORT: String(options.port),
      LOG_LEVEL: 'warn',
      DATABASE_URL: options.databaseUrl,
      WORKER_SWEEP_INTERVAL_MS: '0',
      CLIMATETRADE_PROVIDER: 'mock',
      EMAIL_PROVIDER: 'mock',
      FX_PROVIDER: 'mock',
      EMAIL_REDIRECT_TO: 'pruebas@example.com',
    },
  });
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const response = await fetch(`http://localhost:${options.port}/health`).catch(() => null);
    if (response?.ok === true) {
      return worker;
    }
    await sleep(500);
  }
  worker.kill();
  throw new Error('The worker did not start. Run `npm ci` in services/async-worker first.');
}
