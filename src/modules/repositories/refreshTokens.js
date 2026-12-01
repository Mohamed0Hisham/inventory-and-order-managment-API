import { pool } from "../../db.js";

export async function create({ userId, tokenHash }, db = pool) {
  await db.query(
    `WITH expired AS (
       DELETE FROM refresh_tokens WHERE user_id = $1 AND expires_at <= now()
     )
     INSERT INTO refresh_tokens (user_id, token_hash) VALUES ($1, $2)`,
    [userId, tokenHash],
  );
}

export async function rotate({ tokenHash, nextTokenHash }, db = pool) {
  const { rows } = await db.query(
    `UPDATE refresh_tokens
     SET token_hash = $2
     WHERE token_hash = $1 AND expires_at > clock_timestamp()
     RETURNING user_id AS "userId"`,
    [tokenHash, nextTokenHash],
  );
  return rows[0];
}
