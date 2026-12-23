-- AI receipt scans per Google account per Malaysia date, for the daily caps (ADR 0005). account_key is an HMAC of
-- the Google sub, and nothing here refers to users, so a count outlasts Account deletion. The daily cron deletes
-- rows from before today. scan_usage's counts aren't carried over (SQL can't make the key): caps restart once.
CREATE TABLE scan_quota (
  account_key TEXT NOT NULL,
  date TEXT NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY (account_key, date)
);
CREATE INDEX scan_quota_by_date ON scan_quota (date);

DROP TABLE scan_usage;
