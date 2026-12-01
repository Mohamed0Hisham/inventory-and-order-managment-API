import { createSecretKey } from "node:crypto";
import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  JWT_ACCESS_SECRET: z
    .string()
    .regex(/^[a-fA-F0-9]{64}$/, "Expected a 32-byte secret encoded as hex"),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .default("info"),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const problems = parsed.error.issues
    .map((issue) => `- ${issue.path.join(".")}: ${issue.message}`)
    .join("\n");

  throw new Error(`Invalid environment configuration:\n${problems}`);
}

const env = parsed.data;
const jwtAccessKey = createSecretKey(Buffer.from(env.JWT_ACCESS_SECRET, "hex"));
if (jwtAccessKey.symmetricKeySize !== 32) {
  throw new Error("JWT_ACCESS_SECRET must decode to 32 bytes");
}

export const config = Object.freeze({
  nodeEnv: env.NODE_ENV,
  port: env.PORT,
  database_url: env.DATABASE_URL,
  jwtAccessKey,
  logLevel: env.LOG_LEVEL,
});
