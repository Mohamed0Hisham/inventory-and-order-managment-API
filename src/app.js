import express from "express";
import helmet from "helmet";
import cors from "cors";
import { notFound } from "./common/middleware/not-found.js";
import { errorHandler } from "./common/middleware/error-handler.js";
import { requestLogger } from "./common/middleware/request-logger.js";
import routes from "./modules/index.js";



const app = express();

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
app.disable("x-powered-by");

app.get("/health", async (req, res) => {
  try {
    await pool.query("SELECT 1");
    res.json({ status: "ok" });
  } catch (err) {
    req.log.error({ err }, "health check failed");
    res.status(503).json({ status: "unavailable" });
  }
});

app.use("/api/v1", routes);
app.use(notFound);
app.use(errorHandler);

export default app;
