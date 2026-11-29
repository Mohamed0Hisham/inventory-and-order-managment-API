import pino from "pino";
import { config } from "../config/index.js";

export const logger = pino({
  level: config.logLevel,

  redact: {
    paths: [
      "req.headers.authorization",
      "req.headers.cookie",
      'res.headers["set-cookie"]',
      "*.password",
      "*.passwordHash",
      "*.password_hash",
    ],
    censor: "[REDACTED]",
  },

  transport:
    config.nodeEnv === "development"
      ? { target: "pino-pretty", options: { colorize: true } }
      : undefined,
});
