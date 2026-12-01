import { rateLimit } from "express-rate-limit";
import { AppError } from "../../common/errors.js";

const commonOptions = {
  windowMs: 15 * 60 * 1000,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  handler: (_req, _res, next) =>
    next(new AppError({
      status: 429,
      code: "TOO_MANY_REQUESTS",
      message: "Too many authentication requests. Try again later.",
    })),
};

export const limitLoginByIp = rateLimit({
  ...commonOptions,
  limit: 20,
  identifier: "login-ip",
});

export const limitLoginByEmail = rateLimit({
  ...commonOptions,
  limit: 5,
  identifier: "login-email",
  keyGenerator: (req) => req.valid.body.email,
  skipSuccessfulRequests: true,
});

export const limitRefreshByIp = rateLimit({
  ...commonOptions,
  limit: 60,
  identifier: "refresh-ip",
});
