import { findRoleById } from "../../modules/repositories/users.js";
import { ForbiddenError } from "../errors.js";
import { invalidAccessToken } from "../security/accessToken.js";

export function requireRole(role) {
  return async (req, _res, next) => {
    const currentRole = await findRoleById(req.auth.userId);
    if (!currentRole) throw invalidAccessToken();
    if (currentRole !== role) throw new ForbiddenError();
    next();
  };
}
