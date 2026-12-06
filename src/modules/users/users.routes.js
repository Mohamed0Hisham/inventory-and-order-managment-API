import { Router } from "express";
import { requireAccessToken } from "../../common/middleware/require-access-token.js";
import { getCurrentUser } from "./users.controller.js";

const router = Router();

router.get("/me", requireAccessToken, getCurrentUser);

export default router;
