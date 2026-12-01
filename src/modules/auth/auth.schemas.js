import { z } from "zod";

const text = () =>
  z.string({
    error: (issue) =>
      issue.input === undefined ? "This field is required" : "Must be a string",
  });

export const registerSchema = z.object({
  body: z.strictObject({
    name: text()
      .trim()
      .min(1, "Name can not be empty")
      .max(100, "Name must be at most 100 characters"),
    email: text()
      .trim()
      .toLowerCase()
      .pipe(
        z
          .email("Must be a valid email address")
          .max(254, "Email can be at most 254 characters"),
      ),
    password: text()
      .min(10, "Password must be at least 10 characters")
      .max(128, "Password must be at most 128 characters"),
  }),
});

export const loginSchema = z.object({
  body: z.strictObject({
    email: text()
      .trim()
      .toLowerCase()
      .pipe(
        z
          .email("Must be a valid email address")
          .max(254, "Email can be at most 254 characters"),
      ),
    password: text()
      .min(10, "Password must be at least 10 characters")
      .max(128, "Password must be at most 128 characters"),
  }),
});

export const refreshSchema = z.object({
  body: z.strictObject({
    refreshToken: text().min(1, "Refresh token is required"),
  }),
});
