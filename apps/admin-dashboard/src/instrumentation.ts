/** Runs once, before the first request. Without a valid preproduction setup the panel stops. */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== 'nodejs') {
    return;
  }
  const { assertReadyToStart } = await import('./server/startup');
  await assertReadyToStart();
}
