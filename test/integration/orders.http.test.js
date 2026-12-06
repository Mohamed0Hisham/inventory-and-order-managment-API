import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import supertest from "supertest";
import { createTestDatabase } from "../support/database.js";
import { authTestEnvironment } from "../support/environment.js";

const password = "correct password 123";

describe("orders HTTP integration", { timeout: 30_000 }, () => {
  let database;
  let pool;
  let api;
  let admin;
  let customer;
  let otherCustomer;

  before(async () => {
    database = await createTestDatabase();
    Object.assign(process.env, authTestEnvironment({ databaseUrl: database.url }));
    ({ pool } = await import("../../src/db.js"));
    const { migrate } = await import("../../src/migrate.js");
    await migrate(pool);
    const { default: app } = await import("../../src/app.js");
    api = supertest(app);

    admin = await signIn("orders-admin@example.test");
    customer = await signIn("orders-customer@example.test");
    otherCustomer = await signIn("orders-other@example.test");
    await pool.query("UPDATE users SET role = 'admin' WHERE id = $1", [admin.id]);
  });

  beforeEach(async () => {
    await pool.query("TRUNCATE order_items, orders, products RESTART IDENTITY");
  });

  after(async () => {
    try {
      await pool?.end();
    } finally {
      await database?.close();
    }
  });

  async function signIn(email) {
    const { body: user } = await api.post("/api/v1/auth/register")
      .send({ name: "Order tester", email, password }).expect(201);
    const { body: tokens } = await api.post("/api/v1/auth/login")
      .send({ email, password }).expect(200);
    return { id: user.id, accessToken: tokens.accessToken };
  }

  function request(method, path, actor) {
    const req = api[method]("/api/v1" + path).timeout({ deadline: 5_000 });
    if (actor) req.auth(actor.accessToken, { type: "bearer" });
    return req;
  }

  async function createProduct(stock, price = "19.95") {
    const { body } = await request("post", "/products", admin)
      .send({ name: "Product", price, stock }).expect(201);
    return body;
  }

  function placeOrder(items, actor = customer) {
    return request("post", "/orders", actor).send({ items });
  }

  async function expectError(req, status, code) {
    const { body } = await req.expect(status);
    assert.equal(body.error.code, code);
  }

  async function getStock(id) {
    const { body } = await request("get", `/products/${id}`, customer).expect(200);
    return body.stock;
  }

  test("requires authentication on all routes and limits creation and global listing by role", async () => {
    const product = await createProduct(2);
    const items = [{ productId: product.id, quantity: 1 }];
    for (const req of [
      request("post", "/orders").send({ items }),
      request("get", "/orders"),
      request("get", "/orders/me"),
      request("get", "/orders/1"),
    ]) {
      await expectError(req.expect("WWW-Authenticate", "Bearer"), 401, "INVALID_ACCESS_TOKEN");
    }

    await expectError(placeOrder(items, admin), 403, "FORBIDDEN");
    await expectError(request("get", "/orders", customer), 403, "FORBIDDEN");
    await request("get", "/orders/me", admin).expect(200, {
      items: [],
      pagination: { page: 1, limit: 20, total: 0 },
    });
    assert.equal(await getStock(product.id), 2);
  });

  test("saves the current prices, deducts stock, and preserves prices after catalog updates", async () => {
    const first = await createProduct(6, "0.10");
    const second = await createProduct(3, "0.20");
    const { body: order } = await placeOrder([
      { productId: second.id, quantity: 1 },
      { productId: first.id, quantity: 3 },
    ]).expect(201);

    assert.match(order.id, /^[1-9][0-9]*$/);
    assert.ok(Number.isFinite(Date.parse(order.createdAt)));
    assert.deepEqual(order, {
      id: order.id,
      userId: customer.id,
      items: [
        { productId: first.id, quantity: 3, unitPrice: "0.10" },
        { productId: second.id, quantity: 1, unitPrice: "0.20" },
      ],
      total: "0.50",
      createdAt: order.createdAt,
      updatedAt: order.createdAt,
    });
    assert.equal(await getStock(first.id), 3);
    assert.equal(await getStock(second.id), 2);

    await request("patch", `/products/${first.id}`, admin).send({ price: "9.00" }).expect(200);
    await request("get", `/orders/${order.id}`, customer).expect(200, order);
    await request("get", `/orders/${order.id}`, admin).expect(200, order);
    await expectError(request("get", `/orders/${order.id}`, otherCustomer), 404, "ORDER_NOT_FOUND");
    await expectError(request("get", "/orders/9223372036854775807", customer), 404, "ORDER_NOT_FOUND");
  });

  test("preserves bigint product IDs and exact totals beyond JavaScript integer precision", async () => {
    const productId = "9223372036854775807";
    const quantity = 2147483647;
    await pool.query(
      "INSERT INTO products (id, name, price, stock) VALUES ($1, 'Product', '9999999999.99', $2)",
      [productId, quantity],
    );
    const { body: order } = await placeOrder([{ productId, quantity }]).expect(201);
    assert.deepEqual(order.items, [{ productId, quantity, unitPrice: "9999999999.99" }]);
    assert.equal(order.total, "21474836469978525163.53");
    assert.equal(await getStock(productId), 0);
  });

  test("returns descending pages with a total scoped to the caller or the admin listing", async () => {
    const product = await createProduct(3);
    const items = [{ productId: product.id, quantity: 1 }];
    const { body: oldest } = await placeOrder(items).expect(201);
    const { body: unrelated } = await placeOrder(items, otherCustomer).expect(201);
    const { body: newest } = await placeOrder(items).expect(201);

    await request("get", "/orders", admin).expect(200, {
      items: [newest, unrelated, oldest],
      pagination: { page: 1, limit: 20, total: 3 },
    });
    await request("get", "/orders/me", customer).expect(200, {
      items: [newest, oldest],
      pagination: { page: 1, limit: 20, total: 2 },
    });
    await request("get", "/orders/me", customer).query({ page: 2, limit: 1 }).expect(200, {
      items: [oldest],
      pagination: { page: 2, limit: 1, total: 2 },
    });
    await request("get", "/orders", admin).query({ page: Number.MAX_SAFE_INTEGER, limit: 100 }).expect(200, {
      items: [],
      pagination: { page: Number.MAX_SAFE_INTEGER, limit: 100, total: 3 },
    });
  });

  test("rejects duplicate products, invalid quantities, and client-supplied pricing", async () => {
    const product = await createProduct(3);
    const validItem = { productId: product.id, quantity: 1 };
    for (const items of [
      [],
      [validItem, { ...validItem, quantity: 2 }],
      [{ ...validItem, quantity: 0 }],
      [{ ...validItem, quantity: "1" }],
      [{ ...validItem, quantity: 2147483648 }],
      [{ ...validItem, productId: "9223372036854775808" }],
      [{ ...validItem, unitPrice: "0.00" }],
    ]) {
      await expectError(placeOrder(items), 400, "VALIDATION_ERROR");
    }
    await expectError(
      request("post", "/orders", customer).send({ items: [validItem], userId: otherCustomer.id }),
      400,
      "VALIDATION_ERROR",
    );
    await expectError(request("get", "/orders/me", customer).query({ limit: 101 }), 400, "VALIDATION_ERROR");
    await expectError(request("get", "/orders/9223372036854775808", admin), 400, "VALIDATION_ERROR");
    assert.equal(await getStock(product.id), 3);
  });

  test("rejects unavailable products and insufficient stock without changing any item or stock", async () => {
    const available = await createProduct(5);
    const scarce = await createProduct(1);
    const availableItem = { productId: available.id, quantity: 2 };

    await expectError(
      placeOrder([availableItem, { productId: "9223372036854775807", quantity: 1 }]),
      422,
      "PRODUCT_NOT_FOUND",
    );
    await expectError(
      placeOrder([availableItem, { productId: scarce.id, quantity: 2 }]),
      409,
      "INSUFFICIENT_STOCK",
    );
    assert.equal(await getStock(available.id), 5);
    assert.equal(await getStock(scarce.id), 1);
    await request("get", "/orders", admin).expect(200, {
      items: [],
      pagination: { page: 1, limit: 20, total: 0 },
    });
  });

  test("rolls back the order and stock when PostgreSQL rejects an item insert", async () => {
    const product = await createProduct(5);
    await pool.query(`
      CREATE FUNCTION reject_test_order_item() RETURNS trigger AS $$
      BEGIN
        RAISE EXCEPTION 'test order item failure';
      END;
      $$ LANGUAGE plpgsql;
      CREATE TRIGGER reject_test_order_item
        BEFORE INSERT ON order_items FOR EACH ROW EXECUTE FUNCTION reject_test_order_item();
    `);
    try {
      await expectError(placeOrder([{ productId: product.id, quantity: 2 }]), 500, "INTERNAL_ERROR");
    } finally {
      await pool.query("DROP TRIGGER reject_test_order_item ON order_items");
      await pool.query("DROP FUNCTION reject_test_order_item()");
    }
    assert.equal(await getStock(product.id), 5);
    await request("get", "/orders", admin).expect(200, {
      items: [],
      pagination: { page: 1, limit: 20, total: 0 },
    });
  });

  test("concurrent orders for the same products cannot oversell stock", async () => {
    const first = await createProduct(3);
    const second = await createProduct(2);
    const items = [
      { productId: first.id, quantity: 2 },
      { productId: second.id, quantity: 1 },
    ];
    const results = await Promise.all([placeOrder(items), placeOrder(items.toReversed(), otherCustomer)]);
    assert.deepEqual(results.map(({ status }) => status).sort(), [201, 409]);
    const accepted = results.find(({ status }) => status === 201);
    const rejected = results.find(({ status }) => status === 409);
    assert.equal(rejected.body.error.code, "INSUFFICIENT_STOCK");
    assert.equal(await getStock(first.id), 1);
    assert.equal(await getStock(second.id), 1);
    await request("get", "/orders", admin).expect(200, {
      items: [accepted.body],
      pagination: { page: 1, limit: 20, total: 1 },
    });
  });
});
