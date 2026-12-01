import pinoHttp from "pino-http";
import { randomUUID } from "node:crypto";
import { logger } from "../logger.js";

const SAFE_REQUEST_ID = /^[\w-]{8,64}$/;

export const requestLogger = pinoHttp({
  logger,

  getReqId(req, res) {
    const incoming = req.headers["x-request-id"];
    const id =
      typeof incoming === "string" && SAFE_REQUEST_ID.test(incoming)
        ? incoming
        : randomUUID();

    res.setHeader("X-Request-Id", id);
    return id;
  },

  serializers: {
    req: (req) => ({
      id: req.id,
      method: req.method,
      url: req.url?.split("?", 1)[0],
      ip: req.remoteAddress,
      userAgent: req.headers["user-agent"],
    }),
    res: (res) => ({ statusCode: res.statusCode }),
  },

  customLogLevel(_req, res, err) {
    if (err || res.statusCode >= 500) return "error";
    if (res.statusCode >= 400) return "warn";
    return "info";
  },

  autoLogging: { ignore: (req) => req.url === "/health" },
});
