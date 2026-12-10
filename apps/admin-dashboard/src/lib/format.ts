/**
 * Integer-only COP formatting aligned with Treetokens Constitution Law I.
 * Never outputs decimal fractions for COP amounts.
 */
export function formatCop(amountCop: number, includeCurrency = true): string {
  const safeInteger = Math.round(amountCop);
  const absFormatted = new Intl.NumberFormat('es-CO', {
    maximumFractionDigits: 0,
    minimumFractionDigits: 0,
  }).format(Math.abs(safeInteger));
  const sign = safeInteger < 0 ? '-' : '';
  return includeCurrency ? `${sign}$${absFormatted} COP` : `${sign}$${absFormatted}`;
}

export function formatInt(value: number): string {
  return new Intl.NumberFormat('es-CO', {
    maximumFractionDigits: 0,
    minimumFractionDigits: 0,
  }).format(Math.round(value));
}

export function formatTons(tons: number): string {
  return new Intl.NumberFormat('es-CO', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 2,
  }).format(tons);
}

export function formatProjectPrice(amount: number, currency: 'USD' | 'EUR'): string {
  const formatted = new Intl.NumberFormat('es-CO', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
  return currency === 'EUR' ? `€${formatted} EUR` : `$${formatted} USD`;
}

export function parseCopInput(raw: string): number {
  const digitsOnly = raw.replace(/[^0-9]/g, '');
  if (digitsOnly.length === 0) {
    return 0;
  }
  const parsed = Number.parseInt(digitsOnly, 10);
  return Number.isNaN(parsed) ? 0 : parsed;
}

export function slugifyMerchantCode(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
}

export function extractInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter((segment) => segment.length > 0);
  const first = parts[0]?.[0] ?? 'T';
  const second = parts[1]?.[0] ?? parts[0]?.[1] ?? 'T';
  return `${first}${second}`.toUpperCase();
}

export function generateRandomHex(length: number): string {
  const chars = '0123456789abcdef';
  let result = '';
  for (let idx = 0; idx < length; idx += 1) {
    const pos = Math.floor(Math.random() * chars.length);
    result += chars.charAt(pos);
  }
  return result;
}

export function generateApiKeyPair(code: string, isTest: boolean): {
  apiKey: string;
  secretPlaintext: string;
  secretMasked: string;
} {
  const prefix = isTest ? 'sta_test' : 'sta_live';
  const shortCode = code.replace(/[^a-z0-9]/g, '').slice(0, 10) || 'merchant';
  const suffix = generateRandomHex(12);
  const apiKey = `${prefix}_${shortCode}_${suffix}`;
  const secretPlaintext = `sk_${isTest ? 'test' : 'live'}_${generateRandomHex(32)}`;
  const secretMasked = `kms://sta-prod-keyring/••••••••••••••••${secretPlaintext.slice(-4)}`;
  return { apiKey, secretPlaintext, secretMasked };
}

export function formatUtcShortNow(): string {
  const now = new Date();
  const hours = String(now.getUTCHours()).padStart(2, '0');
  const mins = String(now.getUTCMinutes()).padStart(2, '0');
  return `Hoy ${hours}:${mins}`;
}

export function downloadCsv(
  filename: string,
  headers: readonly string[],
  rows: ReadonlyArray<ReadonlyArray<string | number>>,
): void {
  const escapeCell = (cell: string | number): string => {
    const str = String(cell);
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const lines = [
    headers.map(escapeCell).join(','),
    ...rows.map((row) => row.map(escapeCell).join(',')),
  ];
  const blob = new Blob([`\uFEFF${lines.join('\n')}`], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    document.execCommand('copy');
    document.body.removeChild(textarea);
    return true;
  } catch {
    return false;
  }
}
