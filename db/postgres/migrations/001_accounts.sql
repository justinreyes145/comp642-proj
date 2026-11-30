BEGIN;

-- Preserve existing customer IDs and allow historical fixtures without credentials.
ALTER TABLE users
    ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'customer'
        CHECK (role IN ('customer', 'admin')),
    ADD COLUMN IF NOT EXISTS password_hash text;

CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_key ON users (lower(email));

COMMIT;
