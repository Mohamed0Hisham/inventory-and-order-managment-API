import { Router } from "express";
import authRoutes from "./auth/auth.routes.js";
import productsRoutes from "./products/products.routes.js";
import usersRoutes from "./users/users.routes.js";
const router = Router();

router.use("/auth", authRoutes);
router.use("/products", productsRoutes);
router.use("/users", usersRoutes);

export default router;
