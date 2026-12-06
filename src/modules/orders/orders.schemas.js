import { z } from "zod";
import { idSchema, paginationQuery } from "../../common/schemas.js";

const orderItem = z.strictObject({
  productId: idSchema("Product"),
  quantity: z.int().min(1).max(2147483647),
});

export const createOrderSchema = z.object({
  body: z.strictObject({
    items: z.array(orderItem).min(1).refine(
      (items) => new Set(items.map(({ productId }) => productId)).size === items.length,
      "Each product ID may appear only once per order",
    ),
  }),
});

export const listOrdersSchema = z.object({ query: paginationQuery });
export const orderParamsSchema = z.object({ params: z.object({ id: idSchema("Order") }) });
