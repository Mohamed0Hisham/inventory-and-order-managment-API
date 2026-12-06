import { UnauthorizedError } from "../../common/errors.js";
import { logger } from "../../common/logger.js";
import {
  ACCESS_TOKEN_TTL_SECONDS,
  invalidAccessToken,
  signAccessToken,
} from "../../common/security/accessToken.js";
import { passwordCompare } from "../../common/security/passwordCompare.js";
import { hashPassword } from "../../common/security/passwordHash.js";
import {
  deriveNextRefreshToken,
  generateRefreshToken,
  hashRefreshToken,
} from "../../common/security/refreshToken.js";
import * as refreshTokenRepo from "../repositories/refreshTokens.js";
import * as userRepo from "../repositories/users.js";

function tokenPair(family, refreshToken) {
  return {
    accessToken: signAccessToken(family.userId, family.id),
    tokenType: "Bearer",
    expiresIn: ACCESS_TOKEN_TTL_SECONDS,
    refreshToken,
  };
}

function invalidCredentials() {
  return new UnauthorizedError({
    code: "INVALID_CREDENTIALS",
    message: "The email or password is incorrect",
  });
}

export async function register({ name, email, password }) {
  const passwordHash = await hashPassword(password);
  return userRepo.create({ name, email, passwordHash });
}

export async function login({ email, password }) {
  const user = await userRepo.findCredentialsByEmail(email);
  if (!(await passwordCompare(password, user?.passwordHash))) {
    throw invalidCredentials();
  }

  const refreshToken = generateRefreshToken();
  const family = await refreshTokenRepo.create({
    userId: user.id,
    passwordHash: user.passwordHash,
    tokenHash: hashRefreshToken(refreshToken),
  });
  if (!family) throw invalidCredentials();

  return { userId: user.id, tokens: tokenPair(family, refreshToken) };
}

export async function refresh({ refreshToken }) {
  const nextRefreshToken = deriveNextRefreshToken(refreshToken);
  const family = await refreshTokenRepo.rotate({
    tokenHash: hashRefreshToken(refreshToken),
    nextTokenHash: hashRefreshToken(nextRefreshToken),
  });
  if (family?.reused) {
    logger.warn(
      { userId: family.userId, familyId: family.id },
      "refresh token reuse revoked session",
    );
  }
  if (!family || family.reused) {
    throw new UnauthorizedError({
      code: "INVALID_REFRESH_TOKEN",
      message: "A valid refresh token is required",
    });
  }

  return tokenPair(family, nextRefreshToken);
}

export async function logout(session) {
  await refreshTokenRepo.revoke(session);
}

export async function logoutAll(session) {
  if (!(await refreshTokenRepo.revokeAll(session))) throw invalidAccessToken();
}
