import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mock, test } from "node:test";
import jwt from "jsonwebtoken";
import { authTestEnvironment } from "../support/environment.js";

Object.assign(process.env, authTestEnvironment());
const isActiveFamily = mock.fn();
mock.module("../../src/modules/repositories/refreshTokens.js", { exports: { isActiveFamily } });
const { config } = await import("../../src/config/index.js");
const { signAccessToken, verifyAccessToken } = await import("../../src/common/security/accessToken.js");
const {
  deriveNextRefreshToken,
  generateRefreshToken,
  hashRefreshToken,
} = await import("../../src/common/security/refreshToken.js");

const userId = "9007199254740993";
const familyId = "ea196da3-7925-4a1e-8485-49049ee6ec93";

test("access verification rejects incorrect signatures and claims before checking session state", async () => {
  const { exp, ...claims } = jwt.decode(signAccessToken(userId, familyId));
  const payload = { ...claims, exp };
  const key = config.jwtAccessKey;
  const checksBefore = isActiveFamily.mock.callCount();
  for (const token of [
    jwt.sign(payload, randomBytes(32)),
    jwt.sign(payload, key, { algorithm: "HS384" }),
    jwt.sign({ ...payload, aud: "different-audience" }, key),
    jwt.sign({ ...payload, iss: "different-issuer" }, key),
    jwt.sign({ ...payload, sid: 1 }, key),
    jwt.sign({ ...payload, exp: 1 }, key),
    jwt.sign(claims, key),
  ]) {
    await assert.rejects(verifyAccessToken(token), { code: "INVALID_ACCESS_TOKEN" });
  }
  assert.equal(isActiveFamily.mock.callCount(), checksBefore);
});

test("issued access tokens bind their session and account and use unique token IDs", async () => {
  const first = signAccessToken(userId, familyId);
  const second = signAccessToken(userId, familyId);
  assert.notEqual(jwt.decode(first).jti, jwt.decode(second).jti);

  isActiveFamily.mock.mockImplementationOnce(() => true);
  const claims = await verifyAccessToken(first);
  assert.equal(claims.sub, userId);
  assert.equal(claims.sid, familyId);
  assert.deepEqual(isActiveFamily.mock.calls.at(-1).arguments, [familyId, userId]);

  const failure = new Error("database unavailable");
  isActiveFamily.mock.mockImplementationOnce(() => Promise.reject(failure));
  await assert.rejects(verifyAccessToken(second), (error) => error === failure);
});

test("refresh tokens have base64url entropy, deterministic successors, and SHA-256 storage digests", () => {
  const first = generateRefreshToken();
  const second = generateRefreshToken();
  const successor = deriveNextRefreshToken(first);
  for (const token of [first, second, successor]) {
    assert.match(token, /^[A-Za-z0-9_-]{43}$/);
    assert.equal(Buffer.from(token, "base64url").length, 32);
  }
  assert.notEqual(first, second);
  assert.notEqual(first, successor);
  assert.notEqual(successor, deriveNextRefreshToken(second));
  assert.equal(successor, deriveNextRefreshToken(first));
  assert.equal(
    hashRefreshToken("abc").toString("hex"),
    "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
  );
});
