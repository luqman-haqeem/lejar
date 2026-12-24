-- Photos each Owner has uploaded on Service and vehicle forms per Malaysia date, for the daily limit (scans have
-- their own caps). Unlike scan_quota this is keyed to the
-- user: Account deletion deletes the Owner's photos too, so starting again gains nothing. The daily cron deletes
-- rows from before today.
CREATE TABLE photo_uploads (
  user_id INTEGER NOT NULL REFERENCES users(id),
  date TEXT NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY (user_id, date)
);
CREATE INDEX photo_uploads_by_date ON photo_uploads (date);

-- Where the next orphan photo cleanup carries on listing each prefix of the bucket; null starts from the beginning.
CREATE TABLE cleanup_cursor (
  prefix TEXT PRIMARY KEY,
  cursor TEXT
);
