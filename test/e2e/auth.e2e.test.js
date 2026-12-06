import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import supertest from "supertest";
import { createTestDatabase } from "../support/database.js";
import { authTestEnvironment } from "../support/environment.js";

const authPath = "/api/v1/auth/";

async function freePort() {
  const reservation = createServer().listen(0, "127.0.0.1");
  await once(reservation, "listening");
  const { port } = reservation.address();
  const closed = once(reservation, "close");
  reservation.close();
  await closed;
  return port;
}

function startServer({ databaseUrl, port }) {
  const child = spawn(process.execPath, ["src/index.js"], {
    cwd: new URL("../../", import.meta.url),
    env: { ...process.env, ...authTestEnvironment({ databaseUrl, port }), LOG_LEVEL: "warn" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const closed = new Promise((resolve) => child.once("close", resolve));
  let output = "";
  let startupError;
  const record = (chunk) => { output = (output + chunk).slice(-8_000); };
  child.stdout.on("data", record);
  child.stderr.on("data", record);
  child.once("error", (error) => { startupError = error; });
  const origin = `http://127.0.0.1:${port}`;

  return {
    origin,
    async ready() {
      const deadline = Date.now() + 10_000;
      while (Date.now() < deadline) {
        if (startupError) throw startupError;
        if (child.exitCode !== null || child.signalCode !== null) {
          await closed;
          break;
        }
        const response = await fetch(origin + "/health", { signal: AbortSignal.timeout(500) })
          .catch(() => undefined);
        if (response?.ok) {
          assert.deepEqual(await response.json(), { status: "ok" });
          return;
        }
        await response?.body?.cancel();
        await delay(40);
      }
      throw new Error("API did not become ready.\n" + output);
    },
    async stop() {
      child.kill("SIGTERM");
      const forceStop = setTimeout(() => child.kill("SIGKILL"), 3_000).unref();
      try {
        await closed;
      } finally {
        clearTimeout(forceStop);
      }
    },
  };
}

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
  server = startServer({ databaseUrl: database.url, port: await freePort() });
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
