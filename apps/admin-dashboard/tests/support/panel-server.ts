import { type ChildProcess, spawn, type SpawnOptions } from 'node:child_process';
import { cpSync } from 'node:fs';
import { join } from 'node:path';

import { TEST_ENCRYPTION_KEY } from './api-server';

const BUILD_DIR = join(__dirname, '../../.next');
const SERVER_DIR = join(BUILD_DIR, 'standalone');

export interface PanelServerOptions {
  readonly databaseUrl: string;
  readonly port: number;
  readonly stage?: string;
  readonly workerUrl?: string;
  readonly stdio: SpawnOptions['stdio'];
}

/** Starts the result of `next build` the same way the Dockerfile does. */
export function startPanelServer(options: PanelServerOptions): ChildProcess {
  cpSync(join(BUILD_DIR, 'static'), join(SERVER_DIR, '.next/static'), { recursive: true });
  return spawn(process.execPath, ['server.js'], {
    cwd: SERVER_DIR,
    stdio: options.stdio,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: String(options.port),
      HOSTNAME: 'localhost',
      APP_STAGE: options.stage ?? 'preproduction',
      DATABASE_URL: options.databaseUrl,
      PANEL_BASE_URL: `http://localhost:${options.port}`,
      WORKER_BASE_URL: options.workerUrl ?? 'http://localhost:8081',
      WORKER_AUTH: 'none',
      EMAIL_PROVIDER: 'mock',
      SECRETS_PROVIDER: 'local',
      LOCAL_ENCRYPTION_KEY: TEST_ENCRYPTION_KEY,
    },
  });
}
