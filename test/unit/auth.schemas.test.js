import assert from "node:assert/strict";
import { test } from "node:test";
import { authTestEnvironment } from "../support/environment.js";

Object.assign(process.env, authTestEnvironment());
const { loginSchema, refreshSchema, registerSchema } = await import(
  "../../src/modules/auth/auth.schemas.js"
);

const registration = {
  name: "  Sam Rivera  ",
  email: "  Sam@Example.com ",
  password: "  correct password  ",
};

test("registration trims the name and normalizes email while preserving the password", () => {
  assert.deepEqual(registerSchema.parse({ body: registration }).body, {
    name: "Sam Rivera",
    email: "sam@example.com",
    password: registration.password,
  });
});

test("registration enforces its required fields, UTF-8 password limit, and strict body", () => {
  const maxPassword = "é".repeat(36);
  assert.equal(registerSchema.parse({ body: { ...registration, password: maxPassword } }).body.password, maxPassword);

  for (const fields of [
    { name: "  " },
    { name: "a".repeat(101) },
    { email: "invalid-email" },
    { password: undefined },
    { password: "too short" },
    { password: maxPassword + "a" },
    { role: "admin" },
  ]) {
    assert.equal(registerSchema.safeParse({ body: { ...registration, ...fields } }).success, false);
  }
});

test("login normalizes email and rejects missing, oversized, or extra credentials", () => {
  const { email, password } = registration;
  assert.deepEqual(loginSchema.parse({ body: { email, password } }).body, {
    email: "sam@example.com",
    password,
  });
  for (const body of [
    { email },
    { email, password: "" },
    { email, password: "a".repeat(129) },
    { email: 42, password },
    { email, password, refreshToken: "extra" },
  ]) {
    assert.equal(loginSchema.safeParse({ body }).success, false);
  }
});

test("refresh accepts only a 43-character base64url token in a strict body", () => {
  const refreshToken = "a".repeat(41) + "-_";
  assert.deepEqual(refreshSchema.parse({ body: { refreshToken } }).body, { refreshToken });
  for (const body of [
    {},
    { refreshToken: refreshToken.slice(1) },
    { refreshToken: refreshToken + "a" },
    { refreshToken: "+" + refreshToken.slice(1) },
    { refreshToken, accessToken: "extra" },
  ]) {
    assert.equal(refreshSchema.safeParse({ body }).success, false);
  }
});
