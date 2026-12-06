import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { authTestEnvironment } from "../support/environment.js";

Object.assign(process.env, authTestEnvironment());

const findPublicById = mock.fn();
mock.module("../../src/modules/repositories/users.js", { exports: { findPublicById } });
const { getCurrentUser } = await import("../../src/modules/users/users.controller.js");

const userId = "9007199254740993";
const request = { auth: { userId } };

test("getCurrentUser looks up the authenticated ID and returns its profile", async () => {
  const profile = { id: userId, name: "Sam", email: "sam@example.com", role: "customer" };
  findPublicById.mock.mockImplementationOnce(() => profile);
  const response = {
    set: mock.fn(() => response),
    json: mock.fn(),
  };

  await getCurrentUser(request, response);

  assert.deepEqual(findPublicById.mock.calls.at(-1).arguments, [userId]);
  assert.deepEqual(response.set.mock.calls[0].arguments, ["Cache-Control", "no-store"]);
  assert.deepEqual(response.json.mock.calls[0].arguments, [profile]);
});

test("getCurrentUser rejects a session whose account disappears after authentication", async () => {
  findPublicById.mock.mockImplementationOnce(() => undefined);
  await assert.rejects(getCurrentUser(request, {}), {
    status: 401,
    code: "INVALID_ACCESS_TOKEN",
  });
});

test("getCurrentUser propagates a profile lookup failure to the error handler", async () => {
  const failure = new Error("database unavailable");
  findPublicById.mock.mockImplementationOnce(() => Promise.reject(failure));
  await assert.rejects(getCurrentUser(request, {}), (error) => error === failure);
});
