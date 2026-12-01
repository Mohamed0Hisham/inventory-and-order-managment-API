import { config } from "./config/index.js";
import { migrate } from "./migrate.js";
import { checkConnection, pool } from "./db.js";
import { logger } from "./common/logger.js";
import { purgeExpiredFamilies } from "./modules/repositories/refreshTokens.js";
import app from "./app.js";

async function purgeExpiredSessions() {
  try {
    await purgeExpiredFamilies();
  } catch (err) {
    logger.error({ err }, "failed to purge expired sessions");
  }
}

async function main() {
  await checkConnection();
  await migrate(pool);
  await purgeExpiredSessions();
  const sessionPurge = setInterval(purgeExpiredSessions, 60 * 60 * 1000).unref();

  const server = app.listen(config.port, (error) => {
    logger.info({ port: config.port, env: config.nodeEnv }, "server listening");
  });

  // Graceful shutdown: stop accepting requests, let in-flight ones finish,
  // then release the database connections.
  const shutdown = (signal) => {
    logger.info({ signal }, "shutting down");
    clearInterval(sessionPurge);
    setTimeout(() => {
      logger.error("shutdown timed out, forcing exit");
      process.exit(1);
    }, 10_000).unref();

    server.close(async (err) => {
      await pool.end();
      process.exit(err ? 1 : 0);
    });
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

// After an uncaught error the process state is unknown: log it and let the
// process manager restart a clean instance.
process.on("unhandledRejection", (reason) => {
  logger.fatal({ err: reason }, "unhandled promise rejection");
  process.exit(1);
});
process.on("uncaughtException", (err) => {
  logger.fatal({ err }, "uncaught exception");
  process.exit(1);
});

main().catch((err) => {
  logger.fatal({ err }, "startup failed");
  process.exit(1);
});
