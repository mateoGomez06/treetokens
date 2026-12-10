export interface ErrorDetail {
  readonly field: string;
  readonly message: string;
}

export abstract class DomainError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details: readonly ErrorDetail[];

  protected constructor(
    statusCode: number,
    code: string,
    message: string,
    details: readonly ErrorDetail[] = [],
  ) {
    super(message);
    this.name = new.target.name;
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export class ValidationError extends DomainError {
  public constructor(
    message: string,
    details: readonly ErrorDetail[] = [],
    code = 'VALIDATION_ERROR',
  ) {
    super(400, code, message, details);
  }
}

export class UnauthorizedError extends DomainError {
  public constructor(message: string, code = 'UNAUTHORIZED') {
    super(401, code, message);
  }
}

export class ForbiddenError extends DomainError {
  public constructor(message: string, code = 'MERCHANT_NOT_ACTIVE') {
    super(403, code, message);
  }
}

export class NotFoundError extends DomainError {
  public constructor(message: string, code = 'NOT_FOUND') {
    super(404, code, message);
  }
}

export class ConflictError extends DomainError {
  public constructor(message: string, code = 'CONFLICT_PAYLOAD_MISMATCH') {
    super(409, code, message);
  }
}

export class NoActiveProjectError extends DomainError {
  public constructor(message = 'No active certified carbon project is currently available.') {
    super(503, 'NO_ACTIVE_PROJECT', message);
  }
}

export class InfrastructureError extends DomainError {
  public constructor(message: string, code = 'SERVICE_UNAVAILABLE', statusCode = 503) {
    super(statusCode, code, message);
  }
}
