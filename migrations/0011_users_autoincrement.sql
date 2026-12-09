-- Account ids are never reused (ADR 0003): users.id becomes AUTOINCREMENT, so a deleted newest Owner's id isn't
-- handed to the next sign-up. SQLite can't add AUTOINCREMENT in place, so users is rebuilt with every id kept.
-- vehicles, scan_usage, categories, reminder_devices and reminder_runs all point at users, so foreign keys are
-- deferred: dropping users leaves their rows dangling only until the same ids are inserted back, before commit.
-- Inserting the ids explicitly also starts sqlite_sequence at the highest one.

PRAGMA defer_foreign_keys = on;

CREATE TABLE users_backup AS SELECT * FROM users;
DROP TABLE users;

CREATE TABLE users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  google_sub TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL,
  created_at TEXT NOT NULL
);

INSERT INTO users (id, google_sub, email, created_at) SELECT id, google_sub, email, created_at FROM users_backup;
DROP TABLE users_backup;

PRAGMA defer_foreign_keys = off;
