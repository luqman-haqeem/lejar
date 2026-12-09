-- Deleted Owners whose PostHog usage data is still to be purged (ADR 0002), one row each until PostHog confirms
-- the delete. It holds only the pseudonymous distinct_id, never a user id or email. set_sent_at is when the
-- `$set` that makes PostHog create a person for the id was last sent; null until it is.
CREATE TABLE pending_analytics_deletions (
  distinct_id TEXT PRIMARY KEY,
  queued_at TEXT NOT NULL,
  set_sent_at TEXT,
  attempts INTEGER NOT NULL DEFAULT 0
);
