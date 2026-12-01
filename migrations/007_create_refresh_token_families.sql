CREATE TABLE refresh_token_families (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    BIGINT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + INTERVAL '168 hours')
);

CREATE INDEX refresh_token_families_user_id_idx
    ON refresh_token_families (user_id, created_at DESC, id DESC);
CREATE INDEX refresh_token_families_expiry_idx ON refresh_token_families (expires_at);

ALTER TABLE refresh_tokens
    ADD COLUMN family_id UUID NOT NULL DEFAULT gen_random_uuid(),
    ADD COLUMN used_at TIMESTAMPTZ;

-- Preserve the five newest unexpired sessions for each existing user.
INSERT INTO refresh_token_families (id, user_id, created_at, expires_at)
SELECT family_id, user_id, expires_at - INTERVAL '168 hours', expires_at
FROM (
    SELECT family_id, user_id, expires_at,
           row_number() OVER (PARTITION BY user_id ORDER BY expires_at DESC, family_id) AS position
    FROM refresh_tokens
    WHERE expires_at > now()
) AS existing_sessions
WHERE position <= 5;

DELETE FROM refresh_tokens AS token
WHERE NOT EXISTS (SELECT 1 FROM refresh_token_families WHERE id = token.family_id);

ALTER TABLE refresh_tokens
    ALTER COLUMN family_id DROP DEFAULT,
    ADD FOREIGN KEY (family_id) REFERENCES refresh_token_families (id) ON DELETE CASCADE,
    DROP COLUMN user_id,
    DROP COLUMN expires_at;

CREATE INDEX refresh_tokens_family_id_idx ON refresh_tokens (family_id);
CREATE UNIQUE INDEX refresh_tokens_current_idx ON refresh_tokens (family_id) WHERE used_at IS NULL;

CREATE FUNCTION revoke_sessions_on_password_change() RETURNS trigger AS $$
BEGIN
    DELETE FROM refresh_token_families WHERE user_id = NEW.id;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_users_revoke_sessions_on_password_change
    AFTER UPDATE ON users
    FOR EACH ROW
    WHEN (OLD.password_hash IS DISTINCT FROM NEW.password_hash)
    EXECUTE FUNCTION revoke_sessions_on_password_change();
