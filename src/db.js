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
