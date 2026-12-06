import { Router } from "express";
import { requireAccessToken } from "../../common/middleware/require-access-token.js";
import { requireRole } from "../../common/middleware/require-role.js";
import { validate } from "../../common/middleware/validate.js";
import * as products from "./products.controller.js";
import {
  createProductSchema,
  listProductsSchema,
  productParamsSchema,
  updateProductSchema,
} from "./products.schemas.js";

const router = Router();
const requireAdmin = requireRole("admin");

router.route("/")
  .get(requireAccessToken, validate(listProductsSchema), products.list)
  .post(requireAccessToken, requireAdmin, validate(createProductSchema), products.create);

router.route("/:id")
  .get(requireAccessToken, validate(productParamsSchema), products.get)
  .patch(requireAccessToken, requireAdmin, validate(updateProductSchema), products.update)
  .delete(requireAccessToken, requireAdmin, validate(productParamsSchema), products.remove);

export default router;
