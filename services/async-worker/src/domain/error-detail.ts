const MAX_DETAIL_LENGTH = 500;
const EMAIL_PATTERN = /[^\s@"'<>(),;:]+@[^\s@"'<>(),;:]+\.[^\s@"'<>(),;:]+/g;

/** Third-party error text can echo buyer data, so emails are removed before it is stored. */
export function sanitizeErrorDetail(detail: string): string {
  // PostgreSQL text columns reject the NUL character.
  const withoutNul = detail.split('\u0000').join('');
  return withoutNul.replace(EMAIL_PATTERN, '[email]').trim().slice(0, MAX_DETAIL_LENGTH);
}

export function describeError(error: unknown): string {
  if (!(error instanceof Error)) {
    return sanitizeErrorDetail(String(error));
  }
  // A refused connection arrives as an AggregateError with an empty message.
  const code = 'code' in error && typeof error.code === 'string' ? error.code : error.name;
  return sanitizeErrorDetail(error.message.length > 0 ? error.message : code);
}
