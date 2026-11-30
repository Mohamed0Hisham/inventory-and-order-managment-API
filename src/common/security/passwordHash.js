import bcrypt from "bcryptjs";

export async function hashPassword(plain) {
  const SALT = await bcrypt.genSalt(10);
  return await bcrypt.hash(plain, SALT);
}
