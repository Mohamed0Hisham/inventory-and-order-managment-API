import { createHash, createHmac, randomBytes } from "node:crypto";
import { config } from "../../config/index.js";

const rotationKey = createHmac("sha256", config.jwtAccessKey)
  .update("inventory-api:refresh-token-rotation:v1")
  .digest();

export const REFRESH_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export function generateRefreshToken() {
  return randomBytes(32).toString("base64url");
}

export function hashRefreshToken(token) {
  return createHash("sha256").update(token).digest();
}

export function deriveNextRefreshToken(previousToken) {
  // A retry can recover the same successor from the submitted token and server key.
  return createHmac("sha256", rotationKey).update(previousToken).digest("base64url");
}
