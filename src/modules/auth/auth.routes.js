import { Router } from "express";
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
export default router;
