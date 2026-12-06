import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import pg from "pg";
import supertest from "supertest";
import { createTestDatabase } from "../support/database.js";
import { authTestEnvironment } from "../support/environment.js";
import { startApi } from "../support/server.js";

test("the API refuses startup when its configured database is unavailable", { timeout: 15_000 }, async (t) => {
  const database = await createTestDatabase();
  let server;
  t.after(async () => {
    try {
      await server?.stop();
    } finally {
      await database.close();
    }
  });
  const unavailable = new URL(database.url);
  unavailable.pathname += "_missing";
  server = await startApi({ databaseUrl: unavailable.href });
  assert.deepEqual(await server.exited, { code: 1, signal: null });
  assert.match(server.output, /startup failed/);
});

test("graceful restart preserves accounts and active sessions and purges expired sessions", { timeout: 30_000 }, async (t) => {
  const database = await createTestDatabase();
  const fixture = new pg.Client({ connectionString: database.url });
  let server;
  t.after(async () => {
    try {
      await server?.stop();
    } finally {
      try {
        await fixture.end();
      } finally {
        await database.close();
      }
    }
  });
  const options = {
    databaseUrl: database.url,
    jwtAccessSecret: authTestEnvironment().JWT_ACCESS_SECRET,
  };
  server = await startApi(options);
  await server.ready();
  const first = supertest(server.origin);
  const credentials = { email: "restart@example.test", password: "test password 123" };
  const register = await first.post("/api/v1/auth/register").send({ name: "Sam", ...credentials }).expect(201);
  const login = () => first.post("/api/v1/auth/login").send(credentials).expect(200);
  const { body: active } = await login();
  const { body: expired } = await login();

  const expiredHash = createHash("sha256").update(expired.refreshToken).digest();
  await fixture.connect();
  const updated = await fixture.query(`
    UPDATE refresh_token_families SET expires_at = now() - interval '1 minute'
    WHERE id = (SELECT family_id FROM refresh_tokens WHERE token_hash = $1)
  `, [expiredHash]);
  assert.equal(updated.rowCount, 1);
  assert.deepEqual(await server.stop(), { code: 0, signal: null });

  server = await startApi(options);
  await server.ready();
  const restarted = supertest(server.origin);
  await restarted.get("/api/v1/users/me").auth(active.accessToken, { type: "bearer" }).expect(200, register.body);
  await restarted.post("/api/v1/auth/refresh").send({ refreshToken: active.refreshToken }).expect(200);
  await restarted.post("/api/v1/auth/refresh").send({ refreshToken: expired.refreshToken }).expect(401);
  const { rowCount } = await fixture.query("SELECT 1 FROM refresh_tokens WHERE token_hash = $1", [expiredHash]);
  assert.equal(rowCount, 0);
});
