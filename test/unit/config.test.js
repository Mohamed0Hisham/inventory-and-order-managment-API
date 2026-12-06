import assert from "node:assert/strict";
import { test } from "node:test";
import { authTestEnvironment } from "../support/environment.js";

function importConfig(t, overrides) {
  const values = { ...authTestEnvironment(), ...overrides };
  const prior = Object.fromEntries(Object.keys(values).map((key) => [key, process.env[key]]));
  t.after(() => {
    for (const [key, value] of Object.entries(prior)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  const url = new URL("../../src/config/index.js", import.meta.url);
  url.searchParams.set("test", t.name);
  return import(url);
}

test("configuration provides defaults and decodes a 32-byte signing key", async (t) => {
  const { config } = await importConfig(t, { PORT: undefined, NODE_ENV: undefined, LOG_LEVEL: undefined });
  assert.equal(config.port, 3000);
  assert.equal(config.nodeEnv, "development");
  assert.equal(config.logLevel, "info");
  assert.equal(config.jwtAccessKey.symmetricKeySize, 32);
  assert.ok(Object.isFrozen(config));
});

test("configuration rejects invalid environment values without echoing the supplied secret", async (t) => {
  const secret = "private-invalid-signing-key";
  await assert.rejects(importConfig(t, {
    PORT: "65536",
    DATABASE_URL: "https://example.test",
    JWT_ACCESS_SECRET: secret,
  }), ({ message }) => {
    for (const key of ["PORT", "DATABASE_URL", "JWT_ACCESS_SECRET"]) {
      assert.match(message, new RegExp(`- ${key}:`));
    }
    assert.equal(message.includes(secret), false);
    return true;
  });
});
