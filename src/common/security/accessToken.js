import { randomUUID } from "node:crypto";
import jwt from "jsonwebtoken";
import { config } from "../../config/index.js";
import { UnauthorizedError } from "../errors.js";

const key = Buffer.from(config.jwtAccessSecret, "hex");
const issuer = "inventory-and-order-management";
const audience = "inventory-api";

export function signAccessToken(userId) {
  return jwt.sign({}, key, {
    algorithm: "HS256",
    issuer,
    audience,
    subject: String(userId),
    jwtid: randomUUID(),
    expiresIn: "15m",
  });
}

export function verifyAccessToken(token) {
  try {
    const claims = jwt.verify(token, key, {
      algorithms: ["HS256"],
      issuer,
      audience,
    });
    if (
      typeof claims === "object" &&
      typeof claims.sub === "string" &&
      /^[1-9]\d{0,18}$/.test(claims.sub) &&
      Number.isInteger(claims.exp)
    ) {
      return claims;
    }
  } catch (error) {
    if (!(error instanceof jwt.JsonWebTokenError)) throw error;
  }

  throw new UnauthorizedError({
    code: "INVALID_ACCESS_TOKEN",
    message: "A valid bearer token is required",
  });
}
