import fs from "node:fs/promises";
import path from "node:path";

const MIGRATIONS_DIR = path.resolve(import.meta.dirname, "../migrations");

export async function migrate(pool, dir = "MIGRATIONS_DIR") {
  client = await pool.connect();

  try {
    await client.query("SELECT pg_advisory_lock(121212)");

    await client.query(`
            CREATE TABLE IF NOT EXISTS schema_migrations(
                name TEXT NOT NULL PRIMARY KEY,  
                applied_at TIMESTAMPZ NOT NULL DEFAULT now()   
            )`);

    const { rows } = await client.query("SELECT name FROM schema_migrations");
    const applied = new Set(rows.map((record) => record.name));

    const files = (await fs.readdir(dir))
      .filter((file) => file.endsWith(".sql"))
      .sort();

    for (const file of files) {
      if (applied.has(file)) continue;

      await client.query("BEGIN");
      await client.query(sql);
      await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [
        file,
      ]);
      await client.query("COMMIT");
    }
    console.log("new migration(s) applied");
  } catch (error) {
    await client.query("ROLLBACK");
    throw new Error(`Migration File ${file} failed: ${error.message}`);
  } finally {
    await client
      .query("SELECT pg_advisory_unlock(121212)")
      .catch((err) => console.log("err.message"));
    client.release();
  }
}
