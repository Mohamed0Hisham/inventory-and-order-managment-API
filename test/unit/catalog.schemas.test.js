import assert from "node:assert/strict";
import { test } from "node:test";
import { createOrderSchema, listOrdersSchema, orderParamsSchema } from "../../src/modules/orders/orders.schemas.js";
import {
  createProductSchema,
  listProductsSchema,
  productParamsSchema,
  updateProductSchema,
} from "../../src/modules/products/products.schemas.js";

test("catalog and order pagination applies integer defaults and bounds", () => {
  for (const schema of [listProductsSchema, listOrdersSchema]) {
    const { page, limit } = schema.parse({ query: {} }).query;
    assert.deepEqual({ page, limit }, { page: 1, limit: 20 });

    const parsed = schema.parse({ query: { page: String(Number.MAX_SAFE_INTEGER), limit: "100" } });
    assert.equal(parsed.query.page, Number.MAX_SAFE_INTEGER);
    assert.equal(parsed.query.limit, 100);

    for (const query of [
      { page: "0" }, { page: "1e2" }, { page: "9007199254740992" },
      { page: ["1", "2"] }, { limit: "1.5" }, { limit: "101" },
    ]) {
      assert.equal(schema.safeParse({ query }).success, false);
    }
  }
  assert.equal(listProductsSchema.parse({ query: { q: "%_ lamp" } }).query.q, "%_ lamp");
  assert.equal(listProductsSchema.safeParse({ query: { q: "lamp\0" } }).success, false);
});

test("product and order routes retain canonical signed bigint IDs as strings", () => {
  for (const schema of [productParamsSchema, orderParamsSchema]) {
    const id = "9223372036854775807";
    assert.equal(schema.parse({ params: { id } }).params.id, id);
    for (const invalid of [42, "0", "042", "-1", "1.0", "9223372036854775808"]) {
      assert.equal(schema.safeParse({ params: { id: invalid } }).success, false);
    }
  }
});

test("product creation preserves decimal prices and defaults omitted stock", () => {
  const body = { name: "Desk lamp", price: "9999999999.99" };
  assert.deepEqual(createProductSchema.parse({ body }).body, { ...body, stock: 0 });
  assert.equal(
    createProductSchema.parse({ body: { ...body, stock: Number.MAX_SAFE_INTEGER } }).body.stock,
    Number.MAX_SAFE_INTEGER,
  );
  for (const fields of [
    { price: 1 }, { price: "1.0" }, { price: "01.00" }, { price: "-1.00" },
    { price: "10000000000.00" }, { stock: -1 }, { stock: "1" },
    { stock: Number.MAX_SAFE_INTEGER + 1 }, { name: "Lamp\0" }, { role: "admin" },
  ]) {
    assert.equal(createProductSchema.safeParse({ body: { ...body, ...fields } }).success, false);
  }
});

test("partial product updates preserve omission and accept zero price and stock", () => {
  const params = { id: "1" };
  for (const body of [{ name: "Desk lamp" }, { price: "0.00", stock: 0 }]) {
    assert.deepEqual(updateProductSchema.parse({ params, body }).body, body);
  }
  for (const body of [{}, { price: null }, { stock: null }, { updatedAt: "2026-01-01" }]) {
    assert.equal(updateProductSchema.safeParse({ params, body }).success, false);
  }
});

test("order creation accepts bounded quantities and rejects duplicate or server-owned fields", () => {
  const item = { productId: "9223372036854775807", quantity: 2147483647 };
  const body = { items: [item, { productId: "1", quantity: 1 }] };
  assert.deepEqual(createOrderSchema.parse({ body }).body, body);
  for (const invalid of [
    { items: [] },
    { items: [item, { ...item, quantity: 1 }] },
    { items: [{ ...item, quantity: 2147483648 }] },
    { items: [{ ...item, quantity: 0 }] },
    { items: [{ ...item, quantity: 1.5 }] },
    { items: [{ ...item, quantity: "1" }] },
    { items: [{ ...item, productId: "01" }] },
    { items: [{ ...item, unitPrice: "0.00" }] },
    { items: [item], userId: "1" },
  ]) {
    assert.equal(createOrderSchema.safeParse({ body: invalid }).success, false);
  }
});
