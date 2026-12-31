import { type ChildProcess, spawn, type SpawnOptions } from 'node:child_process';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const SERVICES_DIR = join(__dirname, '../../../../services');

export interface ServiceOptions {
  readonly databaseUrl: string;
  readonly port: number;
  readonly stdio: SpawnOptions['stdio'];
}

/** Starts another program of this repository from its source, and waits until it answers. */
export async function startService(
  name: 'async-worker' | 'ingestion-api',
  { databaseUrl, port, stdio }: ServiceOptions,
  env: Readonly<Record<string, string>>,
): Promise<ChildProcess> {
  const service = spawn(process.execPath, ['--import', 'tsx', 'src/infrastructure/main.ts'], {
    cwd: join(SERVICES_DIR, name),
    stdio,
    env: {
      ...process.env,
      HOST: 'localhost',
      PORT: String(port),
      LOG_LEVEL: 'warn',
      DATABASE_URL: databaseUrl,
      ...env,
    },
  });
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const response = await fetch(`http://localhost:${port}/health`).catch(() => null);
    if (response?.ok === true) {
      return service;
    }
    await sleep(500);
  }
  service.kill();
  throw new Error(`${name} did not start. Run \`npm ci\` in services/${name} first.`);
}
