import assert from "node:assert/strict";
import { copyFile, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import pg from "pg";
import { createTestDatabase } from "../support/database.js";
import { authTestEnvironment } from "../support/environment.js";

Object.assign(process.env, authTestEnvironment());
const { migrate } = await import("../../src/migrate.js");
const migrationDir = new URL("../../migrations/", import.meta.url);
const migrations = (await readdir(migrationDir)).filter((file) => file.endsWith(".sql")).sort();

async function databasePool(t) {
  const database = await createTestDatabase();
  const pool = new pg.Pool({ connectionString: database.url });
  t.after(async () => {
    try {
      await pool.end();
    } finally {
      await database.close();
    }
  });
  return pool;
}

async function migrationFixtureDir(t) {
  const dir = await mkdtemp(join(tmpdir(), "inventory-migrations-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

async function appliedMigrations(pool) {
  const { rows } = await pool.query("SELECT name FROM schema_migrations ORDER BY name");
  return rows.map(({ name }) => name);
}

test("fresh migrations apply once and preserve inventory on a second run", { timeout: 15_000 }, async (t) => {
  const pool = await databasePool(t);
  await migrate(pool);
  assert.deepEqual(await appliedMigrations(pool), migrations);
  const query = "INSERT INTO products (name, price, stock) VALUES ('Lamp', 1.25, 2) RETURNING *";
  const { rows: [created] } = await pool.query(query);

  await migrate(pool);
  assert.deepEqual(await appliedMigrations(pool), migrations);
  const { rows } = await pool.query("SELECT * FROM products");
  assert.deepEqual(rows, [created]);
});

test("the refresh token upgrade preserves the five newest eligible legacy sessions", { timeout: 15_000 }, async (t) => {
  const pool = await databasePool(t);
  const dir = await migrationFixtureDir(t);
  const legacy = migrations.filter((name) => name.slice(0, 3) <= "006");
  for (const file of legacy) await copyFile(new URL(file, migrationDir), join(dir, file));
  await migrate(pool, dir);

  const { rows: [user] } = await pool.query(
    "INSERT INTO users (name, email, password_hash) VALUES ('Legacy', 'legacy@example.test', 'fixture') RETURNING id",
  );
  for (const day of [-1, 1, 2, 3, 4, 5, 6]) {
    await pool.query(
      "INSERT INTO refresh_tokens (token_hash, user_id, expires_at) VALUES ($1, $2, now() + make_interval(days => $3))",
      [Buffer.from(String(day)), user.id, day],
    );
  }

  await migrate(pool);
  const { rows } = await pool.query(`
    SELECT token_hash, family_id, used_at, user_id
    FROM refresh_tokens JOIN refresh_token_families ON refresh_token_families.id = family_id
    ORDER BY expires_at
  `);
  assert.deepEqual(rows.map(({ token_hash }) => token_hash.toString()), ["2", "3", "4", "5", "6"]);
  assert.equal(new Set(rows.map(({ family_id }) => family_id)).size, 5);
  assert.ok(rows.every(({ user_id, used_at }) => user_id === user.id && used_at === null));
  assert.deepEqual(await appliedMigrations(pool), migrations);
});

test("a competing or failed migration leaves the database ready for a corrected retry", { timeout: 15_000 }, async (t) => {
  const pool = await databasePool(t);
  const dir = await migrationFixtureDir(t);
  const filename = "001_fixture.sql";
  await writeFile(join(dir, filename), "CREATE TABLE fixture (id integer); SELECT invalid_column FROM fixture;");

  const blocker = await pool.connect();
  try {
    await blocker.query("SELECT pg_advisory_lock(121212)");
    await assert.rejects(migrate(pool, dir), /Could not acquire migration lock/);
  } finally {
    await blocker.query("SELECT pg_advisory_unlock(121212)");
    blocker.release();
  }

  await assert.rejects(migrate(pool, dir), /Migration File failed/);
  assert.deepEqual(await appliedMigrations(pool), []);
  const { rows: [tables] } = await pool.query("SELECT to_regclass('public.fixture') AS fixture");
  assert.equal(tables.fixture, null);

  await writeFile(join(dir, filename), "CREATE TABLE fixture (id integer);");
  await migrate(pool, dir);
  assert.deepEqual(await appliedMigrations(pool), [filename]);
  await pool.query("INSERT INTO fixture (id) VALUES (1)");
});
