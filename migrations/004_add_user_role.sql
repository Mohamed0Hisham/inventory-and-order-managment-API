ALTER TABLE users
    ADD COLUMN role TEXT NOT NULL DEFAULT 'customer',
    ADD CONSTRAINT users_role_check CHECK (role IN ('admin', 'customer'));