import assert from "node:assert/strict";
import { test } from "node:test";
import { authTestEnvironment } from "../support/environment.js";

Object.assign(process.env, authTestEnvironment());
const { pool, withTransaction } = await import("../../src/db.js");

function transactionClient(t, query = async () => {}) {
  const client = { query: t.mock.fn(query), release: t.mock.fn() };
  t.mock.method(pool, "connect", async () => client);
  return client;
}

test("withTransaction commits successful work and releases its connection", async (t) => {
  const client = transactionClient(t);
  const result = await withTransaction(async (connection) => {
    assert.equal(connection, client);
    await connection.query("SELECT 1");
    return "result";
  });
  assert.equal(result, "result");
  assert.deepEqual(client.query.mock.calls.map((call) => call.arguments[0]), ["BEGIN", "SELECT 1", "COMMIT"]);
  assert.deepEqual(client.release.mock.calls[0].arguments, [undefined]);
});

test("withTransaction rolls back work and returns the original error", async (t) => {
  const client = transactionClient(t);
  const failure = new Error("work failed");
  await assert.rejects(withTransaction(async () => { throw failure; }), (error) => error === failure);
  assert.deepEqual(client.query.mock.calls.map((call) => call.arguments[0]), ["BEGIN", "ROLLBACK"]);
  assert.deepEqual(client.release.mock.calls[0].arguments, [undefined]);
});

test("withTransaction discards a connection whose rollback also fails", async (t) => {
  const commitFailure = new Error("commit failed");
  const rollbackFailure = new Error("rollback failed");
  const client = transactionClient(t, async (sql) => {
    if (sql === "COMMIT") throw commitFailure;
    if (sql === "ROLLBACK") throw rollbackFailure;
  });
  await assert.rejects(withTransaction(async () => "result"), (error) => error === commitFailure);
  assert.deepEqual(client.query.mock.calls.map((call) => call.arguments[0]), ["BEGIN", "COMMIT", "ROLLBACK"]);
  assert.deepEqual(client.release.mock.calls[0].arguments, [rollbackFailure]);
});
