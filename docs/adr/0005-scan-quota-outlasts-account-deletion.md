# Scans are counted per Google account, and the count outlasts Account deletion until the next morning

The daily scan caps bound a paid API's bill, so a scan that was made has to stay counted for the rest of its Malaysia day. An Owner's user id can't carry that count: Account deletion removes the user, and signing in again starts a new Owner with a new id (ADR 0003). So scans are counted in `scan_quota` under `account_key`, an HMAC of the Google `sub` under the `SCAN_QUOTA_KEY` secret, and Account deletion leaves that table alone. Both caps read it: the per-user cap reads the account's row, the global cap sums the day's rows.

This is a deliberate, small exception to "Account deletion removes everything that belongs to the Owner". What stays is a pseudonymous key, a date and a number, with no user id, email or `sub`, and the daily cron (`src/scheduled.ts`) deletes every row from before today. A count is therefore gone by the morning after the day it was made.

Consequences: `scan_quota` has no `user_id`, so the owned-tables check (ADR 0004) doesn't flag it, on purpose: it is quota bookkeeping, not an Owner's data. `SCAN_QUOTA_KEY` has this one job and isn't shared with `SESSION_SECRET` or `ANALYTICS_ID_SECRET`. Changing it restarts everyone's count for the day, and without it scanning fails rather than going uncounted.
