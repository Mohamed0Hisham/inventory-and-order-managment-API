import { randomBytes } from "node:crypto";
import pg from "pg";

export async function createTestDatabase() {
  const connectionString = process.env.TEST_DATABASE_URL;
  const url = connectionString && URL.parse(connectionString);
  if (!url || !["postgres:", "postgresql:"].includes(url.protocol)) {
    throw new Error("Set TEST_DATABASE_URL to a PostgreSQL URL with permission to create databases.");
  }

  const name = `inventory_auth_test_${randomBytes(8).toString("hex")}`;
  const admin = new pg.Client({
    connectionString: url.href,
    connectionTimeoutMillis: 5_000,
  });

  try {
    await admin.connect();
    await admin.query(`CREATE DATABASE "${name}"`);
  } catch (error) {
    await admin.end();
    throw error;
  }

  url.pathname = `/${name}`;
  return {
    url: url.href,
    async close() {
      try {
        await admin.query(`DROP DATABASE "${name}" WITH (FORCE)`);
      } finally {
        await admin.end();
      }
    },
  };
}
