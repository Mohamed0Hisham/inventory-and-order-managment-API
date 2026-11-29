export class AppError extends Error {
  constructor({ status, code, message, details, casue }) {
    super(message, { cause: casue });
    this.name = new.target.name;
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export class ValidationError extends AppError {
  constructor(details, message = 'Request validation failed') {
    super({ status: 400, code: 'VALIDATION_ERROR', message, details });
  }
}

export class UnauthorizedError extends AppError {
  constructor({ code = 'UNAUTHENTICATED', message = 'Authentication required' } = {}) {
    super({ status: 401, code, message });
  }
}

export class ForbiddenError extends AppError {
  constructor({ code = 'FORBIDDEN', message = 'You do not have permission to do this' } = {}) {
    super({ status: 403, code, message });
  }
}

export class NotFoundError extends AppError {
  constructor({ code = 'NOT_FOUND', message = 'Resource not found' } = {}) {
    super({ status: 404, code, message });
  }
}

export class ConflictError extends AppError {
  constructor({ code = 'CONFLICT', message = 'Request conflicts with the current state', details } = {}) {
    super({ status: 409, code, message, details });
  }
}