import { UnauthorizedError } from "../../common/errors.js";
import { signAccessToken } from "../../common/security/accessToken.js";
import { passwordCompare } from "../../common/security/passwordCompare.js";
import { hashPassword } from "../../common/security/passwordHash.js";
import {
  generateRefreshToken,
  hashRefreshToken,
} from "../../common/security/refreshToken.js";
import * as refreshTokenRepo from "../repositories/refreshTokens.js";
import * as userRepo from "../repositories/users.js";

export async function register({ name, email, password }) {
  const passwordHash = await hashPassword(password);
  return userRepo.create({ name, email, passwordHash });
}

export async function login({ email, password }) {
  const user = await userRepo.findCredentialsByEmail(email);
  if (!(await passwordCompare(password, user?.passwordHash))) {
    throw new UnauthorizedError({
      code: "INVALID_CREDENTIALS",
      message: "The email or password is incorrect",
    });
  }

  const token = signAccessToken(user.id);
  const refreshToken = generateRefreshToken();
  await refreshTokenRepo.create({
    userId: user.id,
    tokenHash: hashRefreshToken(refreshToken),
  });
  return { userId: user.id, token, refreshToken };
}

export async function refresh({ refreshToken }) {
  const nextRefreshToken = generateRefreshToken();
  const session = await refreshTokenRepo.rotate({
    tokenHash: hashRefreshToken(refreshToken),
    nextTokenHash: hashRefreshToken(nextRefreshToken),
  });
  if (!session) {
    throw new UnauthorizedError({
      code: "INVALID_REFRESH_TOKEN",
      message: "A valid refresh token is required",
    });
  }

  return {
    token: signAccessToken(session.userId),
    refreshToken: nextRefreshToken,
  };
}
