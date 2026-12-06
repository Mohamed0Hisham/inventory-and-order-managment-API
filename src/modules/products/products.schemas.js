import { z } from "zod";
import { idSchema, paginationQuery } from "../../common/schemas.js";

const text = z.string().refine((value) => !value.includes("\0"), "Must not contain a null character");
const productBody = z.strictObject({
  name: text.min(1, "Name is required"),
  price: z.string().regex(
    /^(0|[1-9][0-9]{0,9})\.[0-9]{2}$/,
    "Price must be a nonnegative decimal string with two fractional digits",
  ),
  stock: z.int().nonnegative(),
});

const params = z.object({
  id: idSchema("Product"),
});

export const productParamsSchema = z.object({ params });

export const listProductsSchema = z.object({
  query: paginationQuery.extend({ q: text.default("") }),
});

export const createProductSchema = z.object({
  body: productBody.extend({ stock: productBody.shape.stock.default(0) }),
});

export const updateProductSchema = z.object({
  params,
  body: productBody.partial().refine(
    (body) => Object.keys(body).length > 0,
    "Provide at least one product field",
  ),
});
