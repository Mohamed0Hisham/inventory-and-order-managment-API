import express from "express";
import helmet from "helmet";
import cors from "cors";
import authRoutes from "./routes/auth/register.js";
import { notFound } from "./common/middleware/not-found.js";
import { errorHandler } from "./common/middleware/error-handler.js";
import { requestLogger } from "./common/middleware/request-logger.js";

const app = express();
app.use(requestLogger);
app.use(cors());
app.use(helmet());
app.use(express.json({ limit: "100kb" }));

app.get("/health", async (req, res) => {
  try {
    await pool.query("SELECT 1");
    res.json({ status: "ok" });
  } catch (err) {
    req.log.error({ err }, "health check failed");
    res.status(503).json({ status: "unavailable" });
  }
});

app.use("/api/v1/auth", authRoutes);
app.use(notFound);
app.use(errorHandler);

export default app;
