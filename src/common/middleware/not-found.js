import { NotFoundError } from '../errors.js';

// Reached only when no route matched; hands over to the error handler so
// unknown URLs get the same JSON error shape as everything else.
export function notFound(_req, _res, next) {
  next(new NotFoundError({ message: 'Route not found' }));
}
