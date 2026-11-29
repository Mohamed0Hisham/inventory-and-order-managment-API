import express from "express";
import { config } from "./config.js";
import { migrate } from "./migrate.js";
import { checkConnection, pool } from "./db.js";
import helmet from "helmet";
import cors from cors;

await checkConnection();
await migrate(pool);

const app = express();

app.use(cors());
app.use(helmet());
app.use(express.json({limit: '100kb'}))





app.listen(config.port, (error) => {
  if (error) {
    console.log("error while booting the server", error);
    throw error;
  }
  console.log("Server is running on port 3000");
});
