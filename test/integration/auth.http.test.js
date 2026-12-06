import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { after, before, beforeEach, describe, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import supertest from "supertest";
import { createTestDatabase } from "../support/database.js";
import { authTestEnvironment } from "../support/environment.js";

const password = "correct password 123";
const authPath = "/api/v1/auth/";

describe("authentication HTTP integration", { timeout: 60_000 }, () => {
  let database;
  let pool;
  let api;
  let clientNumber = 0;

  before(async () => {
    database = await createTestDatabase();
    Object.assign(process.env, authTestEnvironment({ databaseUrl: database.url }));
    ({ pool } = await import("../../src/db.js"));
    const { migrate } = await import("../../src/migrate.js");
    await migrate(pool);
    const { default: app } = await import("../../src/app.js");
    // Give each test its own IP rate-limit counters via the local test proxy.
    app.set("trust proxy", "loopback");
    api = supertest(app);
  });

  beforeEach(() => {
    clientNumber += 1;
  });

  after(async () => {
    try {
      await pool?.end();
    } finally {
      await database?.close();
    }
  });

  function post(endpoint) {
    return api.post(authPath + endpoint)
      .set("X-Forwarded-For", `198.51.100.${clientNumber}`)
      .timeout({ deadline: 8_000 });
  }

  async function register(email) {
    const res = await post("register").send({ name: "  Sam Rivera  ", email, password }).expect(201);
    return res.body;
  }

  async function login(email) {
    const res = await post("login").send({ email, password }).expect(200).expect("Cache-Control", "no-store");
    assert.match(res.body.accessToken, /^[\w-]+\.[\w-]+\.[\w-]+$/);
    assert.match(res.body.refreshToken, /^[A-Za-z0-9_-]{43}$/);
    assert.equal(res.body.tokenType, "Bearer");
    assert.equal(res.body.expiresIn, 900);
    return res.body;
  }

  function refresh({ refreshToken }) {
    return post("refresh").send({ refreshToken });
  }

  function logout(endpoint, { accessToken }) {
    return post(endpoint).set("Authorization", "Bearer " + accessToken);
  }

  function expiredAccessToken(accessToken) {
    const { sid, sub, aud, iss } = jwt.decode(accessToken);
    return jwt.sign({ sid }, Buffer.from(process.env.JWT_ACCESS_SECRET, "hex"), {
      audience: aud,
      issuer: iss,
      subject: sub,
      expiresIn: -1,
    });
  }

  async function expectError(request, status, code) {
    const { body } = await request.expect(status);
    assert.equal(body.error.code, code);
    assert.match(body.error.message, /\S/);
    return body.error;
  }

  function rejectAccess(request) {
    return expectError(request.expect("WWW-Authenticate", "Bearer"), 401, "INVALID_ACCESS_TOKEN");
  }

  function rejectRefresh(tokens) {
    return expectError(refresh(tokens), 401, "INVALID_REFRESH_TOKEN");
  }

  async function countFamilies(userId) {
    const { rows: [row] } = await pool.query(
      "SELECT count(*)::int AS count FROM refresh_token_families WHERE user_id = $1",
      [userId],
    );
    return row.count;
  }

  test("registration persists a normalized customer and rejects duplicates and unknown fields", async () => {
    const email = "register@example.test";
    const invalid = await expectError(
      post("register").send({ name: "Sam", email, password, role: "admin" }),
      400,
      "VALIDATION_ERROR",
    );
    assert.ok(invalid.details.some(({ field }) => field === "role"));

    const user = await register("  REGISTER@EXAMPLE.TEST ");
    assert.equal(user.name, "Sam Rivera");
    assert.equal(user.email, email);
    assert.equal(user.role, "customer");
    for (const field of ["password", "passwordHash", "password_hash"]) {
      assert.equal(Object.hasOwn(user, field), false);
    }
    assert.match(user.id, /^\d+$/);
    assert.ok(Number.isFinite(Date.parse(user.createdAt)));
    assert.equal(user.updatedAt, user.createdAt);

    const { rows: [stored] } = await pool.query("SELECT * FROM users WHERE id = $1", [user.id]);
    assert.equal(stored.email, email);
    assert.notEqual(stored.password_hash, password);
    assert.equal(await bcrypt.compare(password, stored.password_hash), true);
    await expectError(post("register").send({ name: "Duplicate", email, password }), 409, "EMAIL_TAKEN");
  });

  test("login rejects invalid input and credentials, then stores only the refresh digest", async () => {
    const email = "login@example.test";
    const user = await register(email);
    await expectError(post("login").send({ email }), 400, "VALIDATION_ERROR");
    const wrongPassword = await expectError(
      post("login").send({ email, password: "wrong password" }),
      401,
      "INVALID_CREDENTIALS",
    );
    const unknownAccount = await expectError(
      post("login").send({ email: "absent@example.test", password }),
      401,
      "INVALID_CREDENTIALS",
    );
    assert.equal(wrongPassword.message, unknownAccount.message);
    assert.equal(await countFamilies(user.id), 0);

    const tokens = await login("  LOGIN@EXAMPLE.TEST ");
    const claims = jwt.decode(tokens.accessToken);
    assert.equal(claims.sub, user.id);
    const { rows: [stored] } = await pool.query(
      "SELECT token_hash, used_at FROM refresh_tokens WHERE family_id = $1",
      [claims.sid],
    );
    assert.deepEqual(stored.token_hash, createHash("sha256").update(tokens.refreshToken).digest());
    assert.equal(stored.used_at, null);
  });

  test("a sixth login evicts only the oldest session", async () => {
    const email = "session-limit@example.test";
    const user = await register(email);
    const oldest = await login(email);
    const retained = [];
    for (let index = 0; index < 5; index += 1) retained.push(await login(email));

    assert.equal(await countFamilies(user.id), 5);
    await rejectRefresh(oldest);
    await rejectAccess(logout("logout", oldest));
    for (const session of retained) await refresh(session).expect(200);
  });

  test("concurrent refresh retries share a successor and late reuse revokes only that session", async () => {
    const email = "rotation@example.test";
    await register(email);
    const original = await login(email);
    const sibling = await login(email);
    const [first, retry] = await Promise.all([
      refresh(original).expect(200).expect("Cache-Control", "no-store"),
      refresh(original).expect(200),
    ]);
    assert.notEqual(first.body.refreshToken, original.refreshToken);
    assert.equal(retry.body.refreshToken, first.body.refreshToken);
    assert.equal(jwt.decode(first.body.accessToken).sid, jwt.decode(original.accessToken).sid);

    const next = await refresh(first.body).expect(200);
    await rejectRefresh(original);
    await pool.query("UPDATE refresh_tokens SET used_at = now() - interval '1 minute' WHERE token_hash = $1", [
      createHash("sha256").update(original.refreshToken).digest(),
    ]);
    await rejectRefresh(original);
    await rejectRefresh(next.body);
    await rejectAccess(logout("logout", first.body));
    await refresh(sibling).expect(200);
  });

  test("refresh rejects malformed, unknown, and expired tokens", async () => {
    await expectError(refresh({ refreshToken: "short" }), 400, "VALIDATION_ERROR");
    await rejectRefresh({ refreshToken: "a".repeat(43) });

    const email = "expired-session@example.test";
    await register(email);
    const tokens = await login(email);
    await pool.query("UPDATE refresh_token_families SET expires_at = now() - interval '1 second' WHERE id = $1", [
      jwt.decode(tokens.accessToken).sid,
    ]);
    await rejectRefresh(tokens);
    await rejectAccess(logout("logout", tokens));
  });

  test("both logout routes reject missing, malformed, and expired bearer tokens", async () => {
    const email = "bearer@example.test";
    await register(email);
    const tokens = await login(email);
    const expired = expiredAccessToken(tokens.accessToken);
    for (const endpoint of ["logout", "logout-all"]) {
      await rejectAccess(post(endpoint));
      await rejectAccess(post(endpoint).set("Authorization", "Basic invalid"));
      await rejectAccess(logout(endpoint, { accessToken: "invalid" }));
      await rejectAccess(logout(endpoint, { accessToken: expired }));
    }
    await refresh(tokens).expect(200);
  });

  test("logout cascades to all refresh tokens in only the current session", async () => {
    const email = "logout@example.test";
    const user = await register(email);
    const current = await login(email);
    const sibling = await login(email);
    const rotated = await refresh(current).expect(200);

    const result = await logout("logout", current).expect(204);
    assert.equal(result.text, "");
    assert.equal(await countFamilies(user.id), 1);
    const { rowCount } = await pool.query(
      "SELECT 1 FROM refresh_tokens WHERE family_id = $1",
      [jwt.decode(current.accessToken).sid],
    );
    assert.equal(rowCount, 0);
    await rejectRefresh(current);
    await rejectRefresh(rotated.body);
    await rejectAccess(logout("logout", rotated.body));
    await refresh(sibling).expect(200);
  });

  test("logout all leaves no sessions for the caller and preserves the other account", async () => {
    const email = "logout-all@example.test";
    const otherEmail = "other-account@example.test";
    const user = await register(email);
    const other = await register(otherEmail);
    const current = await login(email);
    const sibling = await login(email);
    const unrelated = await login(otherEmail);

    const result = await logout("logout-all", current).expect(204);
    assert.equal(result.text, "");
    assert.equal(await countFamilies(user.id), 0);
    assert.equal(await countFamilies(other.id), 1);
    for (const session of [current, sibling]) {
      await rejectAccess(logout("logout-all", session));
      await rejectRefresh(session);
    }
    await refresh(unrelated).expect(200);
  });

  test("logout all rechecks its caller after waiting for another transaction", async () => {
    const email = "waiting-logout@example.test";
    const user = await register(email);
    const current = await login(email);
    const sibling = await login(email);
    const blocker = await pool.connect();
    let pending;
    try {
      await blocker.query("BEGIN");
      const { rows: [{ pid }] } = await blocker.query("SELECT pg_backend_pid() AS pid");
      await blocker.query("SELECT id FROM users WHERE id = $1 FOR UPDATE", [user.id]);
      pending = rejectAccess(logout("logout-all", current));
      // Keep the response assertion handled while waiting for the lock.
      pending.catch(() => {});
      const deadline = Date.now() + 5_000;
      while (true) {
        const { rowCount } = await pool.query(
          "SELECT 1 FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))",
          [pid],
        );
        if (rowCount > 0) break;
        assert.ok(Date.now() < deadline, "logout all did not wait for the account lock");
        await delay(20);
      }
      await logout("logout", current).expect(204);
    } finally {
      await blocker.query("ROLLBACK");
      blocker.release();
      await pending;
    }
    await refresh(sibling).expect(200);
  });

  test("a refresh racing with logout cannot leave an active session", async () => {
    const email = "racing-refresh@example.test";
    await register(email);
    const current = await login(email);
    const [rotation] = await Promise.all([
      refresh(current),
      logout("logout", current).expect(204),
    ]);

    assert.ok([200, 401].includes(rotation.status));
    await rejectRefresh(current);
    if (rotation.status === 200) {
      await rejectRefresh(rotation.body);
      await rejectAccess(logout("logout", rotation.body));
    }
  });

  test("a password change revokes all sessions and rejects session creation with the old hash", async () => {
    const email = "password-change@example.test";
    const otherEmail = "password-unrelated@example.test";
    const user = await register(email);
    await register(otherEmail);
    const { rows: [credentials] } = await pool.query("SELECT password_hash FROM users WHERE id = $1", [user.id]);
    const existingSessions = [await login(email), await login(email)];
    const unrelated = await login(otherEmail);
    const newPassword = "replacement password 456";
    await pool.query("UPDATE users SET password_hash = $1 WHERE id = $2", [
      await bcrypt.hash(newPassword, 4), user.id,
    ]);

    assert.equal(await countFamilies(user.id), 0);
    for (const session of existingSessions) {
      await rejectAccess(logout("logout", session));
      await rejectRefresh(session);
    }
    const { create } = await import("../../src/modules/repositories/refreshTokens.js");
    assert.equal(await create({
      userId: user.id,
      passwordHash: credentials.password_hash,
      tokenHash: createHash("sha256").update("test stale credential").digest(),
    }), undefined);
    assert.equal(await countFamilies(user.id), 0);

    await expectError(post("login").send({ email, password }), 401, "INVALID_CREDENTIALS");
    await post("login").send({ email, password: newPassword }).expect(200);
    await refresh(unrelated).expect(200);
  });

  test("expired session cleanup skips locked families and cascades their tokens after release", async () => {
    const email = "session-cleanup@example.test";
    const user = await register(email);
    const expired = [await login(email), await login(email)];
    const active = await login(email);
    const [locked, unlocked] = expired.map(({ accessToken }) => jwt.decode(accessToken).sid);
    await pool.query("UPDATE refresh_token_families SET expires_at = now() - interval '1 minute' WHERE id = ANY($1::uuid[])", [
      [locked, unlocked],
    ]);

    const { purgeExpiredFamilies } = await import("../../src/modules/repositories/refreshTokens.js");
    const blocker = await pool.connect();
    let purge;
    let timeout;
    try {
      await blocker.query("BEGIN");
      await blocker.query("SELECT id FROM refresh_token_families WHERE id = $1 FOR UPDATE", [locked]);
      purge = purgeExpiredFamilies();
      const deadline = new Promise((_, reject) => {
        timeout = setTimeout(() => reject(new Error("cleanup waited for a locked family")), 3_000);
      });
      await Promise.race([purge, deadline]);
      const { rows } = await pool.query("SELECT family_id FROM refresh_tokens WHERE family_id = ANY($1::uuid[])", [
        [locked, unlocked],
      ]);
      assert.deepEqual(rows, [{ family_id: locked }]);
    } finally {
      clearTimeout(timeout);
      await blocker.query("ROLLBACK");
      blocker.release();
      await purge;
    }

    await purgeExpiredFamilies();
    const { rowCount } = await pool.query("SELECT 1 FROM refresh_tokens WHERE family_id = $1", [locked]);
    assert.equal(rowCount, 0);
    assert.equal(await countFamilies(user.id), 1);
    await refresh(active).expect(200);
  });

  test("login rate limits normalize email and distinguish failed from successful attempts", async () => {
    const email = "limited@example.test";
    await register(email);
    for (let index = 0; index < 6; index += 1) await login(email);
    for (let index = 0; index < 5; index += 1) {
      const spelling = index % 2 === 0 ? "  LIMITED@EXAMPLE.TEST " : email;
      await expectError(post("login").send({ email: spelling, password: "incorrect" }), 401, "INVALID_CREDENTIALS");
    }
    await expectError(post("login").send({ email, password }).expect("Retry-After", /^\d+$/), 429, "TOO_MANY_REQUESTS");
  });

  test("the login and refresh IP limits apply even to malformed requests", async () => {
    for (const [endpoint, limit] of [["login", 20], ["refresh", 60]]) {
      for (let index = 0; index < limit; index += 1) {
        await post(endpoint).send({}).expect(400);
      }
      await expectError(post(endpoint).send({}).expect("Retry-After", /^\d+$/), 429, "TOO_MANY_REQUESTS");
    }
  });

  describe("GET /api/v1/users/me", () => {
    function getProfile() {
      return api.get("/api/v1/users/me").timeout({ deadline: 8_000 });
    }

    test("returns only the signed-in customer's public profile", async () => {
      const user = await register("profile-customer@example.test");
      const other = await register("profile-other@example.test");
      const { accessToken } = await login(user.email);
      const { body } = await getProfile()
        .query({ userId: other.id })
        .auth(accessToken, { type: "bearer" })
        .expect(200)
        .expect("Cache-Control", "no-store");

      assert.deepEqual(body, {
        id: user.id,
        name: user.name,
        email: user.email,
        role: "customer",
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
      });
    });

    test("returns the admin role and preserves full bigint ID precision", async () => {
      const user = await register("profile-admin@example.test");
      const adminId = "9007199254740993";
      await pool.query("UPDATE users SET id = $1 WHERE id = $2", [adminId, user.id]);
      const { accessToken } = await login(user.email);
      const { rows: [updated] } = await pool.query(
        "UPDATE users SET role = 'admin' WHERE id = $1 RETURNING updated_at",
        [adminId],
      );

      const { body } = await getProfile().auth(accessToken, { type: "bearer" }).expect(200);
      assert.deepEqual(body, {
        ...user,
        id: adminId,
        role: "admin",
        updatedAt: updated.updated_at.toISOString(),
      });
    });

    test("requires a valid bearer token for an active session", async () => {
      const user = await register("profile-bearer@example.test");
      const session = await login(user.email);
      const signedIn = () => getProfile().auth(session.accessToken, { type: "bearer" });

      await rejectAccess(getProfile());
      await rejectAccess(getProfile().auth("invalid", { type: "bearer" }));
      await rejectAccess(getProfile().auth(expiredAccessToken(session.accessToken), { type: "bearer" }));
      await signedIn().expect(200);
      await logout("logout", session).expect(204);
      await rejectAccess(signedIn());
    });

    test("returns a generic 500 response when PostgreSQL is unavailable", async (t) => {
      const user = await register("profile-database-error@example.test");
      const { accessToken } = await login(user.email);
      t.mock.method(pool, "query", async () => { throw new Error("test database connection failure"); });

      const error = await expectError(
        getProfile().auth(accessToken, { type: "bearer" }),
        500,
        "INTERNAL_ERROR",
      );
      assert.equal(error.message, "Something went wrong on our side");
    });
  });
});
