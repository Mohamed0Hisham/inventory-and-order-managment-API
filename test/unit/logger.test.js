import assert from "node:assert/strict";
import { mock, test } from "node:test";
import pino from "pino";
import { authTestEnvironment } from "../support/environment.js";

Object.assign(process.env, authTestEnvironment(), { LOG_LEVEL: "info" });
const entries = [];
mock.module("pino", {
  exports: {
    default: (options) => pino(options, { write: (line) => entries.push(JSON.parse(line)) }),
  },
});
const { logger } = await import("../../src/common/logger.js");

test("structured logging redacts credentials, tokens, and cookie headers", () => {
  const secret = "test-only-secret";
  logger.info({
    accessToken: secret,
    result: { refreshToken: secret, passwordHash: secret },
    req: {
      id: "request-123",
      headers: { authorization: `Bearer ${secret}`, cookie: `session=${secret}` },
      valid: { body: { password: secret, email: "buyer@example.test" } },
    },
    res: { headers: { "set-cookie": [`session=${secret}`] } },
  }, "authentication response");

  assert.equal(entries.length, 1);
  const [entry] = entries;
  assert.equal(JSON.stringify(entry).includes(secret), false);
  assert.equal(entry.req.id, "request-123");
  assert.equal(entry.req.valid.body.email, "buyer@example.test");
  assert.equal(entry.req.valid.body.password, "[REDACTED]");
  assert.equal(entry.result.refreshToken, "[REDACTED]");
});
