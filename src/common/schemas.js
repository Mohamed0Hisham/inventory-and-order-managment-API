import { z } from "zod";

const positiveInteger = z.string()
  .regex(/^[0-9]+$/, "Must be a positive integer")
  .transform(Number)
  .pipe(z.int().positive());

export const paginationQuery = z.object({
  page: positiveInteger.default(1),
  limit: positiveInteger.pipe(z.int().max(100)).default(20),
});

export function idSchema(resource) {
  return z.string()
    .regex(/^[1-9][0-9]{0,18}$/, `Must be a positive ${resource.toLowerCase()} ID`)
    .refine((id) => id.length < 19 || id <= "9223372036854775807", `${resource} ID is out of range`);
}
