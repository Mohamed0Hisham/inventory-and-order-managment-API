import { randomUUID } from "node:crypto";
import jwt from "jsonwebtoken";
import { config } from "../../config/index.js";
import { isActiveFamily } from "../../modules/repositories/refreshTokens.js";
import { UnauthorizedError } from "../errors.js";

const issuer = "inventory-and-order-management";
const audience = "inventory-api";
export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;

export function signAccessToken(userId, familyId) {
  return jwt.sign({ sid: familyId }, config.jwtAccessKey, {
    algorithm: "HS256",
    issuer,
    audience,
    subject: String(userId),
    jwtid: randomUUID(),
    expiresIn: ACCESS_TOKEN_TTL_SECONDS,
  });
}

export function invalidAccessToken() {
  return new UnauthorizedError({
    code: "INVALID_ACCESS_TOKEN",
    message: "A valid bearer token is required",
  });
}

export async function verifyAccessToken(token) {
  let claims;
  try {
    claims = jwt.verify(token, config.jwtAccessKey, {
      algorithms: ["HS256"],
      issuer,
      audience,
    });
  } catch (error) {
    if (!(error instanceof jwt.JsonWebTokenError)) throw error;
  }

  if (
    claims &&
    typeof claims.sub === "string" &&
    typeof claims.sid === "string" &&
    Number.isInteger(claims.exp) &&
    (await isActiveFamily(claims.sid, claims.sub))
  ) {
    return claims;
  }

  throw invalidAccessToken();
}
