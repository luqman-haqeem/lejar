-- Every session carries the version its Owner had at sign-in, and only the current one is honoured: signing out
-- adds one, which ends all of the Owner's sessions (ADR 0003).
ALTER TABLE users ADD COLUMN session_version INTEGER NOT NULL DEFAULT 0;
