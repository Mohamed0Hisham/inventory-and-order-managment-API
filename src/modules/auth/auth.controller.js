import * as authService from "../auth/auth.service.js";

export async function register(req, res) {
  const user = await authService.register(req.valid.body);

  req.log.info({ userId: user.id }, "user registered");
  res.status(201).json(user);
}
