/** Pages of the list. The word is the one used in the address. */
export const FAILURE_VIEWS = ['pendientes', 'resueltos', 'todos'] as const;

export type FailureView = (typeof FAILURE_VIEWS)[number];

export function parseFailureView(value: string | undefined): FailureView {
  return FAILURE_VIEWS.find((view) => view === value) ?? 'pendientes';
}

/**
 * What a person can do with a pending failure:
 * - `RETRY`: return the order to the worker.
 * - `CONFIRM_PURCHASE`: say first whether the purchase was made. Retrying blindly could buy twice.
 * - `CLOSE`: nothing to retry, either because there is no order or because it no longer fails.
 */
export type FailureAction = 'RETRY' | 'CONFIRM_PURCHASE' | 'CLOSE';

const STEP_NAMES: Readonly<Record<string, string>> = {
  PURCHASE: 'Compra del bono',
  UNCERTAIN_PURCHASE: 'Confirmación de la compra',
  CERTIFICATE: 'Certificado',
  EMAIL: 'Envío del correo',
};

/** Without a step, the notice failed before reaching any order. */
export function describeStep(step: string | null): string {
  return STEP_NAMES[step ?? ''] ?? 'Lectura del aviso';
}
