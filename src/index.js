import express from "express";
import pg from "pg";
import { config } from "./config";
import { migrate } from "./migrate";

const pool = new pg.Pool({ connectionString: config.database_url });

await migrate(pool);
const app = express();

app.listen(config.port, () => {
  console.log("Server is running on port 3000");
});
