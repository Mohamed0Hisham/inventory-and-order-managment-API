import { pool, withTransaction } from "../../db.js";

const MAX_SESSIONS_PER_USER = 5;
const RETRY_WINDOW_SECONDS = 20;

export async function create({ userId, passwordHash, tokenHash }) {
  return withTransaction(async (client) => {
    // Serialize logins for this account and recheck the hash after bcrypt finishes.
    const { rowCount } = await client.query(
      "SELECT id FROM users WHERE id = $1 AND password_hash = $2 FOR UPDATE",
      [userId, passwordHash],
    );
    if (rowCount === 0) return;

    await client.query(
      `DELETE FROM refresh_token_families WHERE id IN (
         SELECT id FROM refresh_token_families
         WHERE user_id = $1 ORDER BY created_at DESC, id DESC OFFSET $2
       )`,
      [userId, MAX_SESSIONS_PER_USER - 1],
    );

    const { rows: [family] } = await client.query(
      `INSERT INTO refresh_token_families (user_id) VALUES ($1)
       RETURNING id, user_id AS "userId"`,
      [userId],
    );
    await client.query(
      "INSERT INTO refresh_tokens (family_id, token_hash) VALUES ($1, $2)",
      [family.id, tokenHash],
    );
    return family;
  });
}

export async function rotate({ tokenHash, nextTokenHash }) {
  return withTransaction(async (client) => {
    const { rows: [family] } = await client.query(
      `SELECT family.id, family.user_id AS "userId"
       FROM refresh_token_families AS family
       JOIN refresh_tokens AS token ON token.family_id = family.id
       WHERE token.token_hash = $1 AND family.expires_at > now()
       FOR UPDATE OF family`,
      [tokenHash],
    );
    if (!family) return;

    // Read token state after locking the family so concurrent requests see the committed rotation.
    const { rows: [token] } = await client.query(
      `SELECT used_at IS NOT NULL AS used,
              used_at > now() - make_interval(secs => $2) AS "withinGrace"
       FROM refresh_tokens WHERE token_hash = $1`,
      [tokenHash, RETRY_WINDOW_SECONDS],
    );

    if (!token.used) {
      await client.query(
        "UPDATE refresh_tokens SET used_at = now() WHERE token_hash = $1",
        [tokenHash],
      );
      await client.query(
        "INSERT INTO refresh_tokens (family_id, token_hash) VALUES ($1, $2)",
        [family.id, nextTokenHash],
      );
      return family;
    }

    if (token.withinGrace) {
      const { rowCount } = await client.query(
        "SELECT 1 FROM refresh_tokens WHERE family_id = $1 AND token_hash = $2 AND used_at IS NULL",
        [family.id, nextTokenHash],
      );
      if (rowCount === 1) return family;
      return;
    }

    await client.query("DELETE FROM refresh_token_families WHERE id = $1", [family.id]);
    return { ...family, reused: true };
  });
}

export async function isActiveFamily(familyId, userId) {
  const { rowCount } = await pool.query(
    "SELECT 1 FROM refresh_token_families WHERE id = $1 AND user_id = $2 AND expires_at > now()",
    [familyId, userId],
  );
  return rowCount === 1;
}

export async function revoke({ userId, familyId }) {
  await pool.query(
    "DELETE FROM refresh_token_families WHERE user_id = $1 AND id = $2",
    [userId, familyId],
  );
}

export async function revokeAll({ userId, familyId }) {
  return withTransaction(async (client) => {
    // Use the same account lock as login to order revocation and session creation.
    await client.query("SELECT id FROM users WHERE id = $1 FOR UPDATE", [userId]);

    // The caller's session may have been revoked while waiting for the account lock.
    const { rowCount } = await client.query(
      `SELECT 1 FROM refresh_token_families
       WHERE user_id = $1 AND id = $2 AND expires_at > now() FOR UPDATE`,
      [userId, familyId],
    );
    if (rowCount === 0) return false;

    await client.query("DELETE FROM refresh_token_families WHERE user_id = $1", [userId]);
    return true;
  });
}

export async function purgeExpiredFamilies() {
  await pool.query(
    `DELETE FROM refresh_token_families WHERE id IN (
       SELECT id FROM refresh_token_families WHERE expires_at <= now() FOR UPDATE SKIP LOCKED
     )`,
  );
}
