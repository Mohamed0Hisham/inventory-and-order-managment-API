import { z } from "zod";

const positiveInteger = z.string()
  .regex(/^[0-9]+$/, "Must be a positive integer")
  .transform(Number)
  .pipe(z.int().positive());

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
  id: z.string()
    .regex(/^[1-9][0-9]{0,18}$/, "Must be a positive product ID")
    .refine((id) => id.length < 19 || id <= "9223372036854775807", "Product ID is out of range"),
});

export const productParamsSchema = z.object({ params });

export const listProductsSchema = z.object({
  query: z.object({
    page: positiveInteger.default(1),
    limit: positiveInteger.pipe(z.int().max(100)).default(20),
    q: text.default(""),
  }),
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
