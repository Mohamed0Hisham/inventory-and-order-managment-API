import { Router } from "express";
import { validate } from "../../common/middleware/validate.js";
import { registerSchema } from "./auth.schemas.js";
import * as authController from "./auth.controller.js"
const router = Router();

router.post("/register", validate(registerSchema), authController.register);

export default router;
