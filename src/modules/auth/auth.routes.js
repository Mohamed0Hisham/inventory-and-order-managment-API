import { Router } from "express";
import { validate } from "../../common/middleware/validate.js";
import { loginSchema, refreshSchema, registerSchema } from "./auth.schemas.js";
import * as authController from "./auth.controller.js";
const router = Router();

router.post("/register", validate(registerSchema), authController.register);
router.post("/login", validate(loginSchema), authController.login);
router.post("/refresh", validate(refreshSchema), authController.refresh);
export default router;
