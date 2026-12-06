import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { authTestEnvironment } from "./environment.js";

async function freePort() {
  const reservation = createServer().listen(0, "127.0.0.1");
  await once(reservation, "listening");
  const { port } = reservation.address();
  const closed = once(reservation, "close");
  reservation.close();
  await closed;
  return port;
}

export async function startApi({ databaseUrl, jwtAccessSecret }) {
  const port = await freePort();
  const env = { ...process.env, ...authTestEnvironment({ databaseUrl, port }), LOG_LEVEL: "warn" };
  if (jwtAccessSecret) env.JWT_ACCESS_SECRET = jwtAccessSecret;
  const child = spawn(process.execPath, ["src/index.js"], {
    cwd: new URL("../../", import.meta.url),
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  const closed = new Promise((resolve) => child.once("close", (code, signal) => resolve({ code, signal })));
  let output = "";
  let startupError;
  const record = (chunk) => { output = (output + chunk).slice(-8_000); };
  child.stdout.on("data", record);
  child.stderr.on("data", record);
  child.once("error", (error) => { startupError = error; });
  const origin = `http://127.0.0.1:${port}`;

  return {
    origin,
    exited: closed,
    get output() { return output; },
    async ready() {
      const deadline = Date.now() + 10_000;
      while (Date.now() < deadline) {
        if (startupError) throw startupError;
        if (child.exitCode !== null || child.signalCode !== null) {
          await closed;
          break;
        }
        const response = await fetch(origin + "/api/v1/health", { signal: AbortSignal.timeout(500) })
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
      if (child.exitCode !== null || child.signalCode !== null || !child.pid) return closed;
      child.kill("SIGTERM");
      const forceStop = setTimeout(() => child.kill("SIGKILL"), 3_000).unref();
      try {
        return await closed;
      } finally {
        clearTimeout(forceStop);
      }
    },
  };
}
