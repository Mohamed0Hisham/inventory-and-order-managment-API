import { AppError } from "../errors.js";

// PostgreSQL error codes we translate as a safety net.
// Expected cases (e.g. duplicate email) are handled where they happen;
// this catches the ones nobody anticipated so they don't become a 500.
const PG_UNIQUE_VIOLATION = "23505";
const PG_FOREIGN_KEY_VIOLATION = "23503";
const PG_CHECK_VIOLATION = "23514";

function toHttpError(err) {
  if (err instanceof AppError) {
    return {
      status: err.status,
      code: err.code,
      message: err.message,
      details: err.details,
    };
  }
  // Errors from express.json()
  if (err.type === "entity.parse.failed") {
    return {
      status: 400,
      code: "VALIDATION_ERROR",
      message: "Malformed JSON body",
    };
  }
  if (err.type === "entity.too.large") {
    return {
      status: 413,
      code: "PAYLOAD_TOO_LARGE",
      message: "Request body is too large",
    };
  }

  switch (err.code) {
    case PG_UNIQUE_VIOLATION:
      return {
        status: 409,
        code: "CONFLICT",
        message: "Resource already exists",
      };
    case PG_FOREIGN_KEY_VIOLATION:
      return {
        status: 409,
        code: "CONFLICT",
        message: "Operation conflicts with related data",
      };
    case PG_CHECK_VIOLATION:
      return {
        status: 400,
        code: "VALIDATION_ERROR",
        message: "Value violates a data constraint",
      };
    default:
      return null;
  }
}

export function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);

  const known = toHttpError(err);

  // the default null value, A bug or an outage. Log everything here, tell the client nothing.
  if (!known) {
    res.err = err; // pino-http attaches it to the request-completion log line
    return res.status(500).json({
      error: {
        code: "INTERNAL_ERROR",
        message: "Something went wrong on our side",
        requestId: req.id,
      },
    });
  }

  if (err.cause !== undefined) res.err = err;
  if (known.code === "INVALID_ACCESS_TOKEN") res.set("WWW-Authenticate", "Bearer");
  return res.status(known.status).json({
    error: {
      code: known.code,
      message: known.message,
      details: known.details,
      requestId: req.id,
    },
  });
}
