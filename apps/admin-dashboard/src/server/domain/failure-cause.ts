const CAUSES: Readonly<Record<string, string>> = {
  CLIMATETRADE_UNREACHABLE: 'ClimateTrade no respondió',
  CLIMATETRADE_TIMEOUT: 'ClimateTrade no respondió',
  CLIMATETRADE_INSUFFICIENT_BALANCE:
    'Falta saldo en ClimateTrade: hay que recargarlo antes de reintentar',
  CLIMATETRADE_INVALID_RESPONSE: 'ClimateTrade rechazó o no pudo procesar la compra',
  PURCHASE_OUTCOME_UNKNOWN:
    'No se sabe si el bono se compró: hay que revisarlo en ClimateTrade',
  BELOW_MIN_PURCHASE: 'La orden es menor que la compra mínima del proyecto',
  FX_RATE_UNAVAILABLE: 'No se consiguió la tasa de cambio',
  CERTIFICATE_NOT_AVAILABLE: 'El bono se compró, pero el certificado no está listo',
  BREVO_UNREACHABLE: 'El bono se compró, pero el correo no salió',
  BREVO_INVALID_RESPONSE: 'El bono se compró, pero el correo no salió',
  PROCESSING_INTERRUPTED: 'El proceso se cortó antes de terminar',
  INVALID_EVENT: 'Llegó un aviso que no se puede leer',
};

export interface FailureCause {
  readonly code: string;
  readonly text: string;
}

function describeCode(code: string): string {
  if (code.startsWith('CLIMATETRADE_HTTP_')) {
    return 'ClimateTrade rechazó o no pudo procesar la compra';
  }
  if (code.startsWith('BREVO_HTTP_')) {
    return 'El bono se compró, pero el correo no salió';
  }
  return CAUSES[code] ?? 'Error no reconocido';
}

/** The worker stores `CODE: detail`. The detail may hold provider text, so it is left out. */
export function toFailureCause(lastError: string): FailureCause {
  const code = /^[A-Z][A-Z0-9_]*/.exec(lastError)?.[0] ?? 'DESCONOCIDO';
  return { code, text: describeCode(code) };
}
