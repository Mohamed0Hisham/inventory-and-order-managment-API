import { invalidAccessToken } from "../../common/security/accessToken.js";
import { findPublicById } from "../repositories/users.js";

export async function getCurrentUser(req, res) {
  const user = await findPublicById(req.auth.userId);
  if (!user) throw invalidAccessToken();

  return res.set("Cache-Control", "no-store").json(user);
}
