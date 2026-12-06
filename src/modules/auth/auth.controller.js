import { UnauthorizedError } from "../../common/errors.js";
import * as authService from "./auth.service.js";

export async function register(req, res) {
  const user = await authService.register(req.valid.body);

  req.log.info({ userId: user.id }, "user registered");
  return res.status(201).json(user);
}

export async function login(req, res) {
  try {
    const { userId, tokens } = await authService.login(req.valid.body);
    req.log.info({ userId }, "user has logged in");
    return res.set("Cache-Control", "no-store").json(tokens);
  } catch (error) {
    if (error instanceof UnauthorizedError) req.log.warn({ ip: req.ip }, "login rejected");
    throw error;
  }
}

export async function refresh(req, res) {
  const tokens = await authService.refresh(req.valid.body);
  return res.set("Cache-Control", "no-store").json(tokens);
}

export async function logout(req, res) {
  await authService.logout(req.auth);
  return res.status(204).end();
}

export async function logoutAll(req, res) {
  await authService.logoutAll(req.auth);
  return res.status(204).end();
}
