import { Router } from "express";
import { requireAccessToken } from "../../common/middleware/require-access-token.js";
import { requireRole } from "../../common/middleware/require-role.js";
import { validate } from "../../common/middleware/validate.js";
import * as orders from "./orders.controller.js";
import { createOrderSchema, listOrdersSchema, orderParamsSchema } from "./orders.schemas.js";

const router = Router();

router.route("/")
  .post(requireAccessToken, requireRole("customer"), validate(createOrderSchema), orders.create)
  .get(requireAccessToken, requireRole("admin"), validate(listOrdersSchema), orders.listAll);

router.get("/me", requireAccessToken, validate(listOrdersSchema), orders.listMine);
router.get("/:id", requireAccessToken, validate(orderParamsSchema), orders.get);

export default router;
