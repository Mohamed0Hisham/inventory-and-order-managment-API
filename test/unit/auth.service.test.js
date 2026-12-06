import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { beforeEach, mock, test } from "node:test";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { authTestEnvironment } from "../support/environment.js";

Object.assign(process.env, authTestEnvironment());

const users = { create: mock.fn(), findCredentialsByEmail: mock.fn() };
const sessions = {
  create: mock.fn(),
  rotate: mock.fn(),
  isActiveFamily: mock.fn(),
  revoke: mock.fn(),
  revokeAll: mock.fn(),
};

mock.module("../../src/modules/repositories/users.js", { exports: users });
mock.module("../../src/modules/repositories/refreshTokens.js", { exports: sessions });

const auth = await import("../../src/modules/auth/auth.service.js");
const { config } = await import("../../src/config/index.js");
const { signAccessToken } = await import("../../src/common/security/accessToken.js");
const { requireAccessToken } = await import(
  "../../src/common/middleware/require-access-token.js"
);

const userId = "9007199254740993";
const familyId = "ea196da3-7925-4a1e-8485-49049ee6ec93";
const family = { id: familyId, userId };
const session = { userId, familyId };
const credentials = { email: "sam@example.com", password: "correct password" };
const refreshToken = "r".repeat(43);
const digest = (token) => createHash("sha256").update(token).digest();

beforeEach(() => {
  for (const stub of [...Object.values(users), ...Object.values(sessions)]) {
    stub.mock.resetCalls();
    stub.mock.mockImplementation(() => undefined);
  }
});

function assertTokenPair(tokens) {
  assert.equal(tokens.tokenType, "Bearer");
  assert.equal(tokens.expiresIn, 900);
  assert.match(tokens.refreshToken, /^[A-Za-z0-9_-]{43}$/);
  const claims = jwt.verify(tokens.accessToken, config.jwtAccessKey, {
    algorithms: ["HS256"],
    audience: "inventory-api",
    issuer: "inventory-and-order-management",
  });
  assert.equal(claims.sub, userId);
  assert.equal(claims.sid, familyId);
  assert.equal(claims.exp - claims.iat, 900);
}

test("register hashes the password and returns the public user", async () => {
  const user = { id: userId, name: "Sam", email: credentials.email, role: "customer" };
  users.create.mock.mockImplementation(() => user);
  assert.deepEqual(await auth.register({ name: user.name, ...credentials }), user);

  const [{ arguments: [record] }] = users.create.mock.calls;
  assert.deepEqual(record, { name: user.name, email: user.email, passwordHash: record.passwordHash });
  assert.notEqual(record.passwordHash, credentials.password);
  assert.equal(await bcrypt.compare(credentials.password, record.passwordHash), true);
});

test("login stores a digest for the new session and issues a token pair", async () => {
  const passwordHash = await bcrypt.hash(credentials.password, 4);
  users.findCredentialsByEmail.mock.mockImplementation(() => ({ id: userId, passwordHash }));
  sessions.create.mock.mockImplementation(() => family);

  const result = await auth.login(credentials);
  assert.equal(result.userId, userId);
  assertTokenPair(result.tokens);
  assert.deepEqual(users.findCredentialsByEmail.mock.calls[0].arguments, [credentials.email]);
  assert.deepEqual(sessions.create.mock.calls[0].arguments, [
    { userId, passwordHash, tokenHash: digest(result.tokens.refreshToken) },
  ]);
});

test("login rejects missing users and wrong passwords before creating a session", async () => {
  await assert.rejects(auth.login(credentials), { code: "INVALID_CREDENTIALS" });
  const passwordHash = await bcrypt.hash("a different password", 4);
  users.findCredentialsByEmail.mock.mockImplementation(() => ({ id: userId, passwordHash }));
  await assert.rejects(auth.login(credentials), { code: "INVALID_CREDENTIALS" });
  assert.equal(sessions.create.mock.callCount(), 0);
});

test("login rejects credentials if the repository declines to create the session", async () => {
  const passwordHash = await bcrypt.hash(credentials.password, 4);
  users.findCredentialsByEmail.mock.mockImplementation(() => ({ id: userId, passwordHash }));
  await assert.rejects(auth.login(credentials), { code: "INVALID_CREDENTIALS" });
  assert.equal(sessions.create.mock.callCount(), 1);
});

test("refresh passes the old and successor digests to the repository", async () => {
  sessions.rotate.mock.mockImplementation(() => family);
  const tokens = await auth.refresh({ refreshToken });
  assertTokenPair(tokens);
  assert.notEqual(tokens.refreshToken, refreshToken);
  assert.deepEqual(sessions.rotate.mock.calls[0].arguments, [
    { tokenHash: digest(refreshToken), nextTokenHash: digest(tokens.refreshToken) },
  ]);
});

test("refresh rejects unknown tokens and revoked sessions after reuse", async () => {
  await assert.rejects(auth.refresh({ refreshToken }), { code: "INVALID_REFRESH_TOKEN" });
  sessions.rotate.mock.mockImplementation(() => ({ ...family, reused: true }));
  await assert.rejects(auth.refresh({ refreshToken }), { code: "INVALID_REFRESH_TOKEN" });
});

test("logout revokes the supplied account and session", async () => {
  await auth.logout(session);
  assert.deepEqual(sessions.revoke.mock.calls[0].arguments, [session]);
  assert.equal(sessions.revokeAll.mock.callCount(), 0);
});

test("logout all revokes the account and rejects a session revoked while waiting", async () => {
  sessions.revokeAll.mock.mockImplementationOnce(() => true);
  await auth.logoutAll(session);
  assert.deepEqual(sessions.revokeAll.mock.calls[0].arguments, [session]);
  await assert.rejects(auth.logoutAll(session), { code: "INVALID_ACCESS_TOKEN" });
});

test("bearer middleware gets identity from the JWT and checks the active session", async () => {
  sessions.isActiveFamily.mock.mockImplementation(() => true);
  const next = mock.fn();
  const req = { get: () => "bearer " + signAccessToken(userId, familyId) };
  await requireAccessToken(req, {}, next);
  assert.deepEqual(req.auth, session);
  assert.equal(next.mock.callCount(), 1);
  assert.deepEqual(sessions.isActiveFamily.mock.calls[0].arguments, [familyId, userId]);

  sessions.isActiveFamily.mock.mockImplementation(() => false);
  await assert.rejects(requireAccessToken(req, {}, next), { code: "INVALID_ACCESS_TOKEN" });
  assert.equal(next.mock.callCount(), 1);
});
