import assert from "node:assert/strict";
import { mock, test } from "node:test";

const productRepo = {
  list: mock.fn(), create: mock.fn(), findById: mock.fn(), update: mock.fn(), remove: mock.fn(),
};
const orderRepo = { list: mock.fn(), create: mock.fn(), findVisibleById: mock.fn() };
mock.module("../../src/modules/repositories/products.js", { exports: productRepo });
mock.module("../../src/modules/repositories/orders.js", { exports: orderRepo });
const products = await import("../../src/modules/products/products.controller.js");
const orders = await import("../../src/modules/orders/orders.controller.js");

function response() {
  return {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
    end() { return this; },
  };
}

const id = "9223372036854775807";

test("product controllers forward filters and validated writes and return their results", async () => {
  const product = { id, name: "Lamp", price: "9.95", stock: 2 };
  const query = { page: 2, limit: 10, q: "lamp" };
  const body = { name: "Lamp", price: "9.95", stock: 2 };
  const changes = { stock: 0 };
  const page = { items: [product], pagination: { page: 2, limit: 10, total: 11 } };
  productRepo.list.mock.mockImplementationOnce(() => page);
  productRepo.create.mock.mockImplementationOnce(() => product);
  productRepo.findById.mock.mockImplementationOnce(() => product);
  productRepo.update.mock.mockImplementationOnce(() => ({ ...product, ...changes }));
  productRepo.remove.mock.mockImplementationOnce(() => true);

  assert.equal((await products.list({ valid: { query } }, response())).body, page);
  const created = await products.create({ valid: { body } }, response());
  assert.equal(created.statusCode, 201);
  assert.equal(created.body, product);
  assert.equal((await products.get({ valid: { params: { id } } }, response())).body, product);
  const updated = await products.update({ valid: { params: { id }, body: changes } }, response());
  assert.deepEqual(updated.body, { ...product, stock: 0 });
  const removed = await products.remove({ valid: { params: { id } } }, response());
  assert.equal(removed.statusCode, 204);
  assert.equal(removed.body, undefined);

  assert.deepEqual(productRepo.list.mock.calls.at(-1).arguments, [query]);
  assert.deepEqual(productRepo.create.mock.calls.at(-1).arguments, [body]);
  assert.deepEqual(productRepo.findById.mock.calls.at(-1).arguments, [id]);
  assert.deepEqual(productRepo.update.mock.calls.at(-1).arguments, [id, changes]);
  assert.deepEqual(productRepo.remove.mock.calls.at(-1).arguments, [id]);
});

test("product controllers map an absent record to the same 404", async () => {
  const req = { valid: { params: { id }, body: { stock: 0 } } };
  for (const action of [products.get, products.update, products.remove]) {
    await assert.rejects(action(req, response()), { status: 404, code: "PRODUCT_NOT_FOUND" });
  }
});

test("order controllers use the authenticated identity and validated items", async () => {
  const userId = "42";
  const items = [{ productId: id, quantity: 2 }];
  const order = { id, userId, items };
  const query = { page: 1, limit: 20 };
  const page = { items: [order], pagination: { ...query, total: 1 } };
  const valid = { body: { items }, params: { id }, query };
  const req = { auth: { userId }, valid };
  orderRepo.create.mock.mockImplementationOnce(() => order);
  orderRepo.list.mock.mockImplementation(() => page);
  orderRepo.findVisibleById.mock.mockImplementationOnce(() => order);

  const created = await orders.create(req, response());
  assert.equal(created.statusCode, 201);
  assert.equal(created.body, order);
  assert.equal((await orders.listAll(req, response())).body, page);
  assert.equal((await orders.listMine(req, response())).body, page);
  assert.equal((await orders.get(req, response())).body, order);

  assert.deepEqual(orderRepo.create.mock.calls.at(-1).arguments, [userId, items]);
  assert.deepEqual(orderRepo.list.mock.calls.slice(-2).map((call) => call.arguments), [[query], [query, userId]]);
  assert.deepEqual(orderRepo.findVisibleById.mock.calls.at(-1).arguments, [id, userId]);
});

test("an absent or invisible order has a single 404 result", async () => {
  const req = { auth: { userId: "42" }, valid: { params: { id } } };
  await assert.rejects(orders.get(req, response()), { status: 404, code: "ORDER_NOT_FOUND" });
});
