import { randomBytes } from "node:crypto";

export function authTestEnvironment({
  databaseUrl = "postgres://127.0.0.1:1/unused",
  port = 3000,
} = {}) {
  return {
    NODE_ENV: "test",
    DATABASE_URL: databaseUrl,
    JWT_ACCESS_SECRET: randomBytes(32).toString("hex"),
    LOG_LEVEL: "silent",
    PORT: String(port),
  };
}
