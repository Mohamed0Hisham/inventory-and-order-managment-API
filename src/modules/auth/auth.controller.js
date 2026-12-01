import * as authService from "./auth.service.js";

export async function register(req, res) {
  const user = await authService.register(req.valid.body);

  req.log.info({ userId: user.id }, "user registered");
  return res.status(201).json(user);
}

export async function login(req, res) {
  const { userId, token, refreshToken } = await authService.login(req.valid.body);

  req.log.info({ userId }, "user has logged in");
  return res.set("Cache-Control", "no-store").json({ token, refreshToken });
}

export async function refresh(req, res) {
  const tokens = await authService.refresh(req.valid.body);
  return res.set("Cache-Control", "no-store").json(tokens);
}
