export class AppError extends Error {
  constructor({ status, code, message, details, cause }) {
    super(message, { cause });
    this.name = new.target.name;
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export class ValidationError extends AppError {
  constructor(details, message = "Request validation failed", { cause } = {}) {
    super({ status: 400, code: "VALIDATION_ERROR", message, details, cause });
  }
}

export class UnauthorizedError extends AppError {
  constructor({
    code = "UNAUTHENTICATED",
    message = "Authentication required",
    cause,
  } = {}) {
    super({ status: 401, code, message, cause });
  }
}

export class ForbiddenError extends AppError {
  constructor({
    code = "FORBIDDEN",
    message = "You do not have permission to do this",
    cause,
  } = {}) {
    super({ status: 403, code, message, cause });
  }
}

export class NotFoundError extends AppError {
  constructor({
    code = "NOT_FOUND",
    message = "Resource not found",
    cause,
  } = {}) {
    super({ status: 404, code, message, cause });
  }
}

export class ConflictError extends AppError {
  constructor({
    code = "CONFLICT",
    message = "Request conflicts with the current state",
    details,
    cause,
  } = {}) {
    super({ status: 409, code, message, details, cause });
  }
}
