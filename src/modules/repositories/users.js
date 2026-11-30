import { pool } from "../../db.js";
import { ConflictError } from "../../common/errors.js";

const PG_UNIQUE_VIOLATION = "23505";
const EMAIL_UNIQUE_CONSTRAINT = "users_email_key"; // Postgres' default name for UNIQUE on users.email

// The only columns that may ever leave the repository. Never SELECT * from users:
// the table contains password_hash.
const PUBLIC_COLUMNS = `id, name, email, role, created_at AS "createdAt"`;

export async function create({ name, email, passwordHash }, db = pool) {
  try {
    const { rows } = await db.query(
      `INSERT INTO users (name,email, passwordHash)
            VALUES ($1,$2,$3) 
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
