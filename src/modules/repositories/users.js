import { pool } from "../../db.js";
import { ConflictError } from "../../common/errors.js";

const PG_UNIQUE_VIOLATION = "23505";
const EMAIL_UNIQUE_CONSTRAINT = "users_email_key"; // Postgres' default name for UNIQUE on users.email

// Public responses use this projection so they never expose password_hash.
const PUBLIC_COLUMNS = `id, name, email, role,
  created_at AS "createdAt", updated_at AS "updatedAt"`;

export async function create({ name, email, passwordHash }, db = pool) {
  try {
    const { rows } = await db.query(
      `INSERT INTO users (name, email, password_hash)
       VALUES ($1, $2, $3)
       RETURNING ${PUBLIC_COLUMNS}`,
      [name, email, passwordHash],
    );
    return rows[0];
  } catch (err) {
    if (
      err.code === PG_UNIQUE_VIOLATION &&
      err.constraint === EMAIL_UNIQUE_CONSTRAINT
    ) {
      throw new ConflictError({
        code: "EMAIL_TAKEN",
        message: "An account with this email already exists",
      });
    }
    throw err;
  }
}

export async function findPublicById(userId, db = pool) {
  const { rows } = await db.query(
    `SELECT ${PUBLIC_COLUMNS} FROM users WHERE id = $1`,
    [userId],
  );
  return rows[0];
}

export async function findRoleById(userId, db = pool) {
  const { rows } = await db.query("SELECT role FROM users WHERE id = $1", [userId]);
  return rows[0]?.role;
}

export async function findCredentialsByEmail(email, db = pool) {
  const { rows } = await db.query(
    `SELECT id, password_hash AS "passwordHash" FROM users WHERE email = $1`,
    [email],
  );
  return rows[0];
}
