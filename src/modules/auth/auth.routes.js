import { Router } from "express";
import { validate } from "zod";
import { registerSchema } from "./auth.schemas";

const router = Router();

router.post("/register", validate(registerSchema), authController.register);

export default router;
