import express from "express";
import helmet from "helmet";
import cors from "cors";
import { checkConnection } from "./db.js";
import { notFound } from "./common/middleware/not-found.js";
import { errorHandler } from "./common/middleware/error-handler.js";
import { requestLogger } from "./common/middleware/request-logger.js";
import routes from "./modules/index.js";

const app = express();
app.disable("x-powered-by");

app.use(requestLogger);
app.use(cors());
app.use(
  helmet({
    contentSecurityPolicy: false, // Disable CSP
    hsts: {
      maxAge: 31536000, // 1 year
      includeSubDomains: true,
    },
    referrerPolicy: { policy: "same-origin" },
  }),
);
app.use(express.json({ limit: "100kb" }));
app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

app.get("/api/v1/health", async (_req, res) => {
  try {
    await checkConnection();
  } catch {
    return res.status(503).json({ status: "unavailable" });
  }
  return res.json({ status: "ok" });
});

app.use("/api/v1", routes);
app.use(notFound);
app.use(errorHandler);

export default app;
