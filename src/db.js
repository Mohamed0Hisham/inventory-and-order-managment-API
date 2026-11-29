import pg from "pg";
import { config } from "./config/index.js";

export const pool = new pg.Pool({ connectionString: config.database_url });

// Without this handler, an error on an idle connection can crash the process
pool.on("error", (err) => {
  console.error("Unexpected error on idle Postgres client", err);
});

export async function checkConnection() {
  await pool.query("SELECT 1"); // throws a clear error if the DB is unreachable
}
