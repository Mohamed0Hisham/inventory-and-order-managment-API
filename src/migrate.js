import fs from "node:fs/promises";
import path from "node:path";
import { logger } from "./common/logger.js";

// get the path to this directory -> step up one level -> get into the migrations directory
const MIGRATIONS_DIR = path.resolve(import.meta.dirname, "../migrations");

export async function migrate(pool, dir = MIGRATIONS_DIR) {
  const client = await pool.connect();

  try {
    // not a distributed nor concurrent system, so the lock may not be neccessary here. but it's a good practice.
    const { rows: locks } = await client.query(
      "SELECT pg_try_advisory_lock(121212) AS locked",
    );
    if (!locks[0].locked)
      throw new Error(
        "Could not acquire migration lock — another migrator is running",
      );

    // our source of truth regarding what sql migration files has been executed already.
    await client.query(`
            CREATE TABLE IF NOT EXISTS schema_migrations(
                name TEXT NOT NULL PRIMARY KEY,  
                applied_at TIMESTAMP NOT NULL DEFAULT now()   
            )`);

    const { rows } = await client.query("SELECT name FROM schema_migrations");
    const applied = new Set(rows.map((record) => record.name)); // Set Data Structure to make sure no duplicate files

    // our migration files that will increase along the way
    const files = (await fs.readdir(dir))
      .filter((file) => file.endsWith(".sql"))
      .sort();

    for (const file of files) {
      if (applied.has(file)) continue; // file already executed

      try {
        const sql = await fs.readFile(path.join(dir, file), "utf8"); //the actual sql query
        await client.query("BEGIN");
        await client.query(sql);
        await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [
          file,
        ]);
        await client.query("COMMIT");

        logger.info({ migration: file }, "migration applied");
      } catch (error) {
        await client.query("ROLLBACK");
        throw new Error(`Migration File failed: ${error.message}`);
      }
    }
  } finally {
    try {
      await client.query("SELECT pg_advisory_unlock(121212)");
      client.release();
    } catch (err) {
      logger.warn(
        { err },
        "failed to release advisory lock; destroying connection",
      );
      client.release(true);
    }
  }
}
