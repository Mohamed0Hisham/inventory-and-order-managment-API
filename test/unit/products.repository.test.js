import assert from "node:assert/strict";
import { test } from "node:test";
import { authTestEnvironment } from "../support/environment.js";

Object.assign(process.env, authTestEnvironment());
const { pool } = await import("../../src/db.js");
const { remove } = await import("../../src/modules/repositories/products.js");

test("product deletion maps both PostgreSQL foreign key conflict codes for order references", async (t) => {
  const query = t.mock.method(pool, "query");
  for (const code of ["23503", "23001"]) {
    query.mock.mockImplementationOnce(async () => {
      throw Object.assign(new Error("product is referenced"), {
        code,
        constraint: "order_items_product_id_fkey",
      });
    });
    await assert.rejects(remove("42"), { status: 409, code: "PRODUCT_IN_USE" });
  }
});

test("product deletion preserves unrelated database failures", async (t) => {
  const failure = Object.assign(new Error("another reference"), {
    code: "23503",
    constraint: "another_product_id_fkey",
  });
  t.mock.method(pool, "query", async () => { throw failure; });
  await assert.rejects(remove("42"), (error) => error === failure);
});
