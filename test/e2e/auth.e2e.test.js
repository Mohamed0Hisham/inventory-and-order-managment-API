import assert from "node:assert/strict";
import { test } from "node:test";
import supertest from "supertest";
import { createTestDatabase } from "../support/database.js";
import { startApi } from "../support/server.js";

const authPath = "/api/v1/auth/";

test("clients can sign in, read their profile, refresh, and sign out", { timeout: 30_000 }, async (t) => {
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
  const post = (endpoint) => api.post(authPath + endpoint).timeout({ deadline: 5_000 });
  const credentials = { email: "journey@example.test", password: "test password 123" };
  const otherCredentials = { ...credentials, email: "other@example.test" };
  const login = async (account) => (await post("login").send(account).expect(200)).body;
  const refresh = ({ refreshToken }) => post("refresh").send({ refreshToken });
  const logout = (endpoint, { accessToken }) => post(endpoint).auth(accessToken, { type: "bearer" });
  const profile = ({ accessToken }) => api.get("/api/v1/users/me")
    .timeout({ deadline: 5_000 })
    .auth(accessToken, { type: "bearer" });

  const registration = await post("register").send({ ...credentials, name: "Sam" }).expect(201);
  assert.equal(registration.body.email, credentials.email);
  await post("register").send({ ...otherCredentials, name: "Alex" }).expect(201);

  const phone = await login(credentials);
  const desktop = await login(credentials);
  const otherAccount = await login(otherCredentials);
  const refreshedPhone = (await refresh(phone).expect(200)).body;
  assert.notEqual(refreshedPhone.refreshToken, phone.refreshToken);
  const currentUser = await profile(refreshedPhone).expect(200);
  assert.deepEqual(currentUser.body, registration.body);

  await logout("logout", refreshedPhone).expect(204, "");
  await refresh(refreshedPhone).expect(401);
  await profile(refreshedPhone).expect(401);
  await logout("logout-all", phone).expect(401).expect("WWW-Authenticate", "Bearer");
  const refreshedDesktop = (await refresh(desktop).expect(200)).body;

  const tablet = await login(credentials);
  await logout("logout-all", refreshedDesktop).expect(204, "");
  for (const session of [refreshedDesktop, tablet]) {
    await refresh(session).expect(401);
    await logout("logout", session).expect(401);
  }
  await refresh(otherAccount).expect(200);

  const newSession = await login(credentials);
  await refresh(newSession).expect(200);
  await logout("logout", newSession).expect(204, "");
});
