CREATE TABLE refresh_tokens (
    token_hash BYTEA PRIMARY KEY,
    user_id    BIGINT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + INTERVAL '168 hours')
);

CREATE INDEX refresh_tokens_user_id_idx ON refresh_tokens (user_id);
