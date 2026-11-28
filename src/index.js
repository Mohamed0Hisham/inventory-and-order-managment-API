import express from "express";
import { config } from "./config.js";
import { migrate } from "./migrate.js";
import { checkConnection, pool } from "./db.js";

await checkConnection();
await migrate(pool);
const app = express();

app.listen(config.port, () => {
  console.log("Server is running on port 3000");
});
