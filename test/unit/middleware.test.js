import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { UnauthorizedError } from "../../src/common/errors.js";
import { errorHandler } from "../../src/common/middleware/error-handler.js";
import { validate } from "../../src/common/middleware/validate.js";
import { createOrderSchema, listOrdersSchema } from "../../src/modules/orders/orders.schemas.js";
import { authTestEnvironment } from "../support/environment.js";

Object.assign(process.env, authTestEnvironment());
const findRoleById = mock.fn();
mock.module("../../src/modules/repositories/users.js", { exports: { findRoleById } });
const { requireRole } = await import("../../src/common/middleware/require-role.js");

test("role middleware checks the current account role and handles a missing account", async () => {
  const adminOnly = requireRole("admin");
  const req = { auth: { userId: "42", role: "admin" } };
  const next = mock.fn();
  findRoleById.mock.mockImplementationOnce(() => "admin");
  await adminOnly(req, {}, next);
  assert.equal(next.mock.callCount(), 1);
  assert.deepEqual(findRoleById.mock.calls[0].arguments, ["42"]);

  findRoleById.mock.mockImplementationOnce(() => "customer");
  await assert.rejects(adminOnly(req, {}, next), { status: 403, code: "FORBIDDEN" });
  await assert.rejects(adminOnly(req, {}, next), { status: 401, code: "INVALID_ACCESS_TOKEN" });
  assert.equal(next.mock.callCount(), 1);
});

test("validation middleware stores parsed values and reports nested field paths", () => {
  const list = { query: { page: "2" } };
  const next = mock.fn();
  validate(listOrdersSchema)(list, {}, next);
  assert.deepEqual(list.valid.query, { page: 2, limit: 20 });
  assert.deepEqual(next.mock.calls[0].arguments, []);

  const invalid = { body: { items: [{ productId: "1", quantity: 0, unitPrice: "0.00" }] } };
  validate(createOrderSchema)(invalid, {}, next);
  const [error] = next.mock.calls[1].arguments;
  assert.equal(invalid.valid, undefined);
  assert.equal(error.code, "VALIDATION_ERROR");
  assert.ok(error.details.some(({ location, field }) => location === "body" && field === "items.0.quantity"));
  assert.ok(error.details.some(({ field, message }) => field === "items.0.unitPrice" && message === "Unknown field"));
});

function errorResponse() {
  return {
    headers: {},
    set(name, value) { this.headers[name] = value; return this; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

test("error middleware maps constraint failures without returning PostgreSQL details", () => {
  for (const [sqlstate, status, code] of [
    ["23505", 409, "CONFLICT"], ["23503", 409, "CONFLICT"], ["23514", 400, "VALIDATION_ERROR"],
  ]) {
    const error = Object.assign(new Error("private database details"), { code: sqlstate });
    const response = errorResponse();
    errorHandler(error, { id: "test-request" }, response, mock.fn());
    assert.equal(response.statusCode, status);
    assert.equal(response.body.error.code, code);
    assert.equal(response.body.error.requestId, "test-request");
    assert.doesNotMatch(response.body.error.message, /private database details/);
  }
});

test("error middleware applies the bearer challenge and conceals unexpected errors", () => {
  const response = errorResponse();
  const req = { id: "test-request" };
  errorHandler(new UnauthorizedError({ code: "INVALID_ACCESS_TOKEN" }), req, response, mock.fn());
  assert.equal(response.statusCode, 401);
  assert.equal(response.headers["WWW-Authenticate"], "Bearer");

  const failure = new Error("private database details");
  const unexpected = errorResponse();
  errorHandler(failure, req, unexpected, mock.fn());
  assert.equal(unexpected.statusCode, 500);
  assert.equal(unexpected.err, failure);
  assert.deepEqual(unexpected.body.error, {
    code: "INTERNAL_ERROR",
    message: "Something went wrong on our side",
    requestId: req.id,
  });

  const next = mock.fn();
  errorHandler(failure, req, { headersSent: true }, next);
  assert.deepEqual(next.mock.calls[0].arguments, [failure]);
});
