import assert from "node:assert/strict";
import { test } from "node:test";
import pg from "pg";
import supertest from "supertest";
import { createTestDatabase } from "../support/database.js";
import { startApi } from "../support/server.js";

test("an admin manages inventory and customers order from it with private order histories", { timeout: 30_000 }, async (t) => {
  const database = await createTestDatabase();
  let server;
  t.after(async () => {
    try {
      await server?.stop();
    } finally {
      await database.close();
    }
  });
  server = await startApi({ databaseUrl: database.url });
  await server.ready();
  const api = supertest(server.origin);

  function request(method, path, session) {
    const req = api[method]("/api/v1" + path).timeout({ deadline: 5_000 });
    if (session) req.auth(session.accessToken, { type: "bearer" });
    return req;
  }

  const credentials = (email) => ({ email, password: "test password 123" });
  const login = async (email) => (
    await request("post", "/auth/login").send(credentials(email)).expect(200)
  ).body;
  const adminEmail = "stockroom@example.test";
  const buyerEmail = "buyer@example.test";
  const otherEmail = "other-buyer@example.test";
  const { body: adminUser } = await request("post", "/auth/register")
    .send({ name: "Warehouse admin", ...credentials(adminEmail) }).expect(201);
  await request("post", "/auth/register").send({ name: "Buyer", ...credentials(buyerEmail) }).expect(201);
  await request("post", "/auth/register").send({ name: "Other buyer", ...credentials(otherEmail) }).expect(201);

  // Registration creates customers, so assign the admin role in the fixture database.
  const fixture = new pg.Client({ connectionString: database.url });
  try {
    await fixture.connect();
    await fixture.query("UPDATE users SET role = 'admin' WHERE id = $1", [adminUser.id]);
  } finally {
    await fixture.end();
  }

  const admin = await login(adminEmail);
  const buyer = await login(buyerEmail);
  const outsider = await login(otherEmail);
  const { body: lamp } = await request("post", "/products", admin)
    .send({ name: "Desk Lamp", price: "19.95", stock: 3 }).expect(201);
  const { body: discontinued } = await request("post", "/products", admin)
    .send({ name: "Floor Lamp", price: "27.50" }).expect(201);
  await request("delete", `/products/${discontinued.id}`, admin).expect(204, "");

  await request("get", "/products", buyer).query({ q: "LAMP", limit: 1 }).expect(200, {
    items: [lamp],
    pagination: { page: 1, limit: 1, total: 1 },
  });
  const { body: order } = await request("post", "/orders", buyer)
    .send({ items: [{ productId: lamp.id, quantity: 2 }] }).expect(201);
  assert.deepEqual(order.items, [{ productId: lamp.id, quantity: 2, unitPrice: "19.95" }]);
  assert.equal(order.total, "39.90");

  const rejected = await request("post", "/orders", outsider)
    .send({ items: [{ productId: lamp.id, quantity: 2 }] }).expect(409);
  assert.equal(rejected.body.error.code, "INSUFFICIENT_STOCK");
  const inventory = await request("get", `/products/${lamp.id}`, buyer).expect(200);
  assert.equal(inventory.body.stock, 1);
  await request("patch", `/products/${lamp.id}`, admin).send({ price: "22.00" }).expect(200);

  await request("get", `/orders/${order.id}`, buyer).expect(200, order);
  await request("get", `/orders/${order.id}`, outsider).expect(404);
  await request("get", `/orders/${order.id}`, admin).expect(200, order);
  await request("get", "/orders", buyer).expect(403);
  for (const [path, session] of [["/orders", admin], ["/orders/me", buyer]]) {
    await request("get", path, session).expect(200, {
      items: [order],
      pagination: { page: 1, limit: 20, total: 1 },
    });
  }
  await request("get", "/orders/me", outsider).expect(200, {
    items: [],
    pagination: { page: 1, limit: 20, total: 0 },
  });
  const conflict = await request("delete", `/products/${lamp.id}`, admin).expect(409);
  assert.equal(conflict.body.error.code, "PRODUCT_IN_USE");
});
