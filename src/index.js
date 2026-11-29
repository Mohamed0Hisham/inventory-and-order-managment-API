import { config } from "./config/index.js";
import { migrate } from "./migrate.js";
import { checkConnection, pool } from "./db.js";

async function main() {
  await checkConnection();
  await migrate(pool);

  const server = app.listen(config.port, (error) => {
    if (error) {
      console.log("error while booting the server", error);
      throw error;
    }
    console.log("Server is running on port 3000");
  });
}
