import { hashPassword } from "../../common/security/passwordHash.js";
import * as userRepo from "../repositories/users.js";

export async function register({ name, email, password }) {
  const passwordHash = await hashPassword(password);
  return userRepo.create({ name, email, passwordHash });
}
