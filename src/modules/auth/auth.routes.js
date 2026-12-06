import { Router } from "express";
import { requireAccessToken } from "../../common/middleware/require-access-token.js";
import { validate } from "../../common/middleware/validate.js";
import {
  limitLoginByEmail,
  limitLoginByIp,
  limitRefreshByIp,
} from "./auth.rateLimits.js";
import { loginSchema, refreshSchema, registerSchema } from "./auth.schemas.js";
import * as authController from "./auth.controller.js";
const router = Router();

router.post("/register", validate(registerSchema), authController.register);
router.post(
  "/login",
  limitLoginByIp,
  validate(loginSchema),
  limitLoginByEmail,
  authController.login,
);
router.post("/refresh", limitRefreshByIp, validate(refreshSchema), authController.refresh);
router.post("/logout", requireAccessToken, authController.logout);
router.post("/logout-all", requireAccessToken, authController.logoutAll);
export default router;
