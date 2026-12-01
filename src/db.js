import pg from "pg";
import { config } from "./config/index.js";
import { logger } from "./common/logger.js";

export const pool = new pg.Pool({
  connectionString: config.database_url,
  connectionTimeoutMillis: 5_000,
});

// Without this handler, an error on an idle connection can crash the process
pool.on("error", (err) => {
  logger.error({ err }, "unexpected error on idle Postgres client");
});

export async function checkConnection() {
  await pool.query("SELECT 1"); // throws a clear error if the DB is unreachable
}

export async function withTransaction(run) {
  const client = await pool.connect();
  let releaseError;
  try {
    await client.query("BEGIN");
    const result = await run(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch (rollbackError) {
      releaseError = rollbackError;
    }
    throw error;
  } finally {
    client.release(releaseError);
  }
}
