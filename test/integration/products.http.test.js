import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import supertest from "supertest";
import { createTestDatabase } from "../support/database.js";
import { authTestEnvironment } from "../support/environment.js";

const productsPath = "/api/v1/products";
const password = "correct password 123";

describe("products HTTP integration", { timeout: 30_000 }, () => {
  let database;
  let pool;
  let api;
  let admin;
  let customer;

  before(async () => {
    database = await createTestDatabase();
    Object.assign(process.env, authTestEnvironment({ databaseUrl: database.url }));
    ({ pool } = await import("../../src/db.js"));
    const { migrate } = await import("../../src/migrate.js");
    await migrate(pool);
    const { default: app } = await import("../../src/app.js");
    api = supertest(app);

    admin = await signIn("products-admin@example.test");
    customer = await signIn("products-customer@example.test");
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
      .send({ name: "Product tester", email, password }).expect(201);
    const { body: tokens } = await api.post("/api/v1/auth/login")
      .send({ email, password }).expect(200);
    return { id: user.id, accessToken: tokens.accessToken };
  }

  function request(method, { id, actor } = {}) {
    const path = id === undefined ? productsPath : `${productsPath}/${id}`;
    const req = api[method](path).timeout({ deadline: 5_000 });
    if (actor) req.auth(actor.accessToken, { type: "bearer" });
    return req;
  }

  async function createProduct(body) {
    return (await request("post", { actor: admin }).send(body).expect(201)).body;
  }

  async function expectError(req, status, code) {
    const { body } = await req.expect(status);
    assert.equal(body.error.code, code);
  }

  test("requires authentication for all operations and the current admin role for writes", async () => {
    const product = await createProduct({ name: "Desk lamp", price: "19.95" });
    const { id } = product;
    const operations = [
      request("get"),
      request("post").send({ name: "Shelf", price: "8.50" }),
      request("get", { id }),
      request("patch", { id }).send({ stock: 2 }),
      request("delete", { id }),
    ];
    for (const operation of operations) {
      await expectError(operation.expect("WWW-Authenticate", "Bearer"), 401, "INVALID_ACCESS_TOKEN");
    }

    await request("get", { actor: customer }).expect(200);
    await request("get", { id, actor: customer }).expect(200, product);

    await expectError(
      request("post", { actor: customer }).send({ name: "Shelf", price: "8.50" }),
      403,
      "FORBIDDEN",
    );
    await expectError(request("patch", { id, actor: customer }).send({ stock: 2 }), 403, "FORBIDDEN");
    await expectError(request("delete", { id, actor: customer }), 403, "FORBIDDEN");
    await pool.query("UPDATE users SET role = 'customer' WHERE id = $1", [admin.id]);
    try {
      await expectError(request("delete", { id, actor: admin }), 403, "FORBIDDEN");
      await request("get", { id, actor: admin }).expect(200, product);
    } finally {
      await pool.query("UPDATE users SET role = 'admin' WHERE id = $1", [admin.id]);
    }
  });

  test("creates, patches, and deletes products while preserving omitted fields and exact prices", async () => {
    const initial = await createProduct({ name: "Lamp", price: "9999999999.99" });
    const { id, createdAt } = initial;
    assert.match(id, /^[1-9][0-9]*$/);
    assert.ok(Number.isFinite(Date.parse(createdAt)));
    assert.deepEqual(initial, {
      id,
      name: "Lamp",
      price: "9999999999.99",
      stock: 0,
      createdAt,
      updatedAt: createdAt,
    });

    const stock = Number.MAX_SAFE_INTEGER;
    const { body: stocked } = await request("patch", { id, actor: admin }).send({ stock }).expect(200);
    assert.deepEqual(stocked, { ...initial, stock, updatedAt: stocked.updatedAt });
    assert.ok(Date.parse(stocked.updatedAt) >= Date.parse(createdAt));

    await Promise.all([
      request("patch", { id, actor: admin }).send({ name: "Desk lamp", price: "0.00" }).expect(200),
      request("patch", { id, actor: admin }).send({ stock: 0 }).expect(200),
    ]);
    const { body: current } = await request("get", { id, actor: customer }).expect(200);
    assert.equal(current.name, "Desk lamp");
    assert.equal(current.price, "0.00");
    assert.equal(current.stock, 0);
    assert.equal(current.createdAt, createdAt);

    await request("delete", { id, actor: admin }).expect(204, "");
    await expectError(request("get", { id, actor: customer }), 404, "PRODUCT_NOT_FOUND");
    await expectError(request("delete", { id, actor: admin }), 404, "PRODUCT_NOT_FOUND");
    await expectError(request("patch", { id, actor: admin }).send({ stock: 3 }), 404, "PRODUCT_NOT_FOUND");
  });

  test("lists by ascending ID with case-insensitive literal search and filtered pagination", async () => {
    const list = (query = {}) => request("get", { actor: customer }).query(query).expect(200);
    assert.deepEqual((await list()).body, { items: [], pagination: { page: 1, limit: 20, total: 0 } });

    const first = await createProduct({ name: "Reading lamp", price: "11.00" });
    const second = await createProduct({ name: "Desk LAMP", price: "19.95" });
    const literal = await createProduct({ name: "Bracket 100%_ready", price: "2.00" });
    const similar = await createProduct({ name: "Bracket 100XYready", price: "2.00" });
    assert.deepEqual((await list()).body, {
      items: [first, second, literal, similar],
      pagination: { page: 1, limit: 20, total: 4 },
    });
    assert.deepEqual((await list({ page: 2, limit: 1, q: "LaMp" })).body, {
      items: [second],
      pagination: { page: 2, limit: 1, total: 2 },
    });
    assert.deepEqual((await list({ q: "%_" })).body.items, [literal]);
    assert.deepEqual((await list({ page: Number.MAX_SAFE_INTEGER, limit: 100, q: "lamp" })).body, {
      items: [],
      pagination: { page: Number.MAX_SAFE_INTEGER, limit: 100, total: 2 },
    });
  });

  test("validates pagination, IDs, numeric bounds, and strict create and patch payloads", async () => {
    for (const query of [{ page: 0 }, { page: "1.5" }, { limit: 101 }, { page: ["1", "2"] }]) {
      await expectError(request("get", { actor: customer }).query(query), 400, "VALIDATION_ERROR");
    }

    const validBody = { name: "Lamp", price: "4.50" };
    for (const invalidFields of [
      { name: "" },
      { price: 4.5 },
      { price: "10000000000.00" },
      { stock: -1 },
      { stock: Number.MAX_SAFE_INTEGER + 1 },
      { id: "3" },
    ]) {
      const create = request("post", { actor: admin }).send({ ...validBody, ...invalidFields });
      await expectError(create, 400, "VALIDATION_ERROR");
    }

    const { id } = await createProduct(validBody);
    for (const body of [{}, { stock: null }, { stock: 1.5 }, { createdAt: "2026-01-01" }]) {
      await expectError(request("patch", { id, actor: admin }).send(body), 400, "VALIDATION_ERROR");
    }
    await expectError(request("get", { id: "0", actor: customer }), 400, "VALIDATION_ERROR");
    await expectError(
      request("get", { id: "9223372036854775808", actor: customer }),
      400,
      "VALIDATION_ERROR",
    );
  });

  test("round-trips the largest PostgreSQL product ID as a string", async () => {
    const id = "9223372036854775807";
    await pool.query("INSERT INTO products (id, name, price) VALUES ($1, 'Lamp', 9.00)", [id]);
    const { body } = await request("get", { id, actor: customer }).expect(200);
    assert.equal(body.id, id);
    assert.equal(body.price, "9.00");
    await request("delete", { id, actor: admin }).expect(204);
  });

  test("returns PRODUCT_IN_USE when an order references the product", async () => {
    const product = await createProduct({ name: "Desk lamp", price: "19.95", stock: 2 });
    const { rows: [order] } = await pool.query(
      "INSERT INTO orders (user_id) VALUES ($1) RETURNING id",
      [customer.id],
    );
    await pool.query(
      "INSERT INTO order_items (order_id, product_id, quantity, unit_price) VALUES ($1, $2, 1, $3)",
      [order.id, product.id, product.price],
    );

    await expectError(request("delete", { id: product.id, actor: admin }), 409, "PRODUCT_IN_USE");
    await request("get", { id: product.id, actor: customer }).expect(200, product);
  });
});
