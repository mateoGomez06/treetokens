/** Raised by read-only queries to third parties when they could not give an answer. */
export class ExternalServiceError extends Error {
  public readonly code: string;

  public constructor(code: string, message: string) {
    super(message);
    this.name = 'ExternalServiceError';
    this.code = code;
  }
}
