import bcrypt from "bcryptjs";

// Use the same bcrypt cost for failed logins with unknown email addresses.
const DUMMY_HASH = "$2b$10$i83CLv6YxKB49S6LPRODLOP/JqjLnHX/WuxkI6RLQnkAHkudrQZBm";

export async function passwordCompare(plain, passwordHash) {
  const matches = await bcrypt.compare(plain, passwordHash ?? DUMMY_HASH);
  return passwordHash != null && matches;
}
