import { z } from "zod";
import { REFRESH_TOKEN_PATTERN } from "../../common/security/refreshToken.js";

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
      .refine((password) => Buffer.byteLength(password, "utf8") <= 72, {
        message: "Password must be at most 72 UTF-8 bytes",
      }),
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
      .min(1, "Password is required")
      .max(128, "Password must be at most 128 characters"),
  }),
});

export const refreshSchema = z.object({
  body: z.strictObject({
    refreshToken: text().regex(
      REFRESH_TOKEN_PATTERN,
      "Refresh token must be a 43-character base64url string",
    ),
  }),
});
