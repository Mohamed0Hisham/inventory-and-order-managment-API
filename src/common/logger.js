import pino from "pino";
import { config } from "../config/index.js";

const credentials = [
  "password",
  "passwordHash",
  "password_hash",
  "accessToken",
  "refreshToken",
];

export const logger = pino({
  level: config.logLevel,

  redact: {
    paths: [
      "req.headers.authorization",
      "req.headers.cookie",
      'res.headers["set-cookie"]',
      ...credentials.flatMap((field) => [
        field,
        `*.${field}`,
        `*.body.${field}`,
        `req.valid.body.${field}`,
      ]),
    ],
    censor: "[REDACTED]",
  },

  transport:
    config.nodeEnv === "development"
      ? { target: "pino-pretty", options: { colorize: true } }
      : undefined,
});
