import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import supertest from "supertest";
import { createTestDatabase } from "../support/database.js";
import { authTestEnvironment } from "../support/environment.js";

let database;
let pool;
let api;

before(async () => {
  database = await createTestDatabase();
  Object.assign(process.env, authTestEnvironment({ databaseUrl: database.url }));
  ({ pool } = await import("../../src/db.js"));
  const { default: app } = await import("../../src/app.js");
  api = supertest(app);
});

after(async () => {
  try {
    await pool?.end();
  } finally {
    await database?.close();
  }
});

test("the public readiness probe checks PostgreSQL and reports when it is unavailable", async (t) => {
  await api.get("/api/v1/health").expect(200, { status: "ok" });
  const query = t.mock.method(pool, "query", async () => { throw new Error("database unavailable"); });

  await api.get("/api/v1/health").expect(503, { status: "unavailable" });
  assert.equal(query.mock.callCount(), 1);
  await api.get("/health").expect(200, { status: "ok" });
  assert.equal(query.mock.callCount(), 1);
});

test("an unknown route returns a JSON error with the accepted request ID", async () => {
  const requestId = "inventory-test-123";
  const { body } = await api.get("/api/v1/unknown")
    .set("X-Request-Id", requestId)
    .expect("X-Request-Id", requestId)
    .expect("Content-Type", /application\/json/)
    .expect(404);

  assert.deepEqual(body, { error: { code: "NOT_FOUND", message: "Route not found", requestId } });
});

test("the request logger replaces missing or invalid client IDs with traceable UUIDs", async () => {
  for (const incoming of [undefined, "invalid client id", "a".repeat(65)]) {
    const req = api.get("/api/v1/unknown");
    if (incoming !== undefined) req.set("X-Request-Id", incoming);
    const { body, headers } = await req.expect(404);
    assert.match(headers["x-request-id"], /^[0-9a-f-]{36}$/);
    assert.equal(body.error.requestId, headers["x-request-id"]);
  }
});

test("the JSON parser returns the expected error for malformed and oversized bodies", async () => {
  const path = "/api/v1/auth/register";
  const malformed = await api.post(path).type("json").send('{"name":').expect(400);
  assert.equal(malformed.body.error.code, "VALIDATION_ERROR");
  assert.equal(malformed.body.error.message, "Malformed JSON body");

  const oversized = await api.post(path).send({ name: "a".repeat(101 * 1024) }).expect(413);
  assert.equal(oversized.body.error.code, "PAYLOAD_TOO_LARGE");
});

test("CORS preflight works without a session and responses include security headers", async () => {
  const { headers } = await api.options("/api/v1/orders")
    .set("Origin", "https://inventory.example")
    .set("Access-Control-Request-Method", "POST")
    .set("Access-Control-Request-Headers", "authorization,content-type")
    .expect("Access-Control-Allow-Origin", "*")
    .expect(204);
  assert.ok(headers["access-control-allow-methods"].split(",").includes("POST"));
  assert.match(headers["access-control-allow-headers"], /authorization/i);

  const health = await api.get("/health").expect("X-Content-Type-Options", "nosniff").expect(200);
  assert.equal(health.headers["x-powered-by"], undefined);
});
