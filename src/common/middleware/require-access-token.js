import { verifyAccessToken } from "../security/accessToken.js";

export async function requireAccessToken(req, _res, next) {
  const token = req.get("Authorization")?.match(/^Bearer +(\S+)$/i)?.[1];
  const { sub, sid } = await verifyAccessToken(token);
  req.auth = { userId: sub, familyId: sid };
  next();
}
