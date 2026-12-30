import 'server-only';

import { getContainer } from './container';
import { assertPreproductionDatabase } from './infrastructure/postgres/database';

export async function assertReadyToStart(): Promise<void> {
  try {
    await assertPreproductionDatabase(getContainer().pool);
  } catch (error: unknown) {
    const reason = error instanceof Error ? error.message : String(error);
    console.error(`\nEl panel no puede arrancar. ${reason}\n`);
    process.exit(1);
  }
}
