# Account ids are never reused, and a session needs a living Owner

Sessions are signed cookies carrying the user id, and the PostHog `distinct_id` is an HMAC of that id (ADR 0002). Once Account deletion exists, a plain SQLite `INTEGER PRIMARY KEY` would hand a deleted newest Owner's id to the next sign-up, so the deleted Owner's leftover cookie would open a stranger's account, and the stranger's usage events would join the deleted Owner's under one `distinct_id` (PostHog warns against reusing a deleted distinct id). So `users.id` is `AUTOINCREMENT`, which never hands an id out twice, and the session guard also rejects a cookie whose user row is gone, clearing it and sending the browser to `/login`.

Consequences: rebuilding `users` with `AUTOINCREMENT` is a table-rebuild migration, and the guard adds a user lookup to every signed-in request. Dropping either half reopens the hole: `AUTOINCREMENT` alone still lets a deleted Owner's cookie reach pages for an id that no longer exists, and the guard alone can't stop ids being reused.

See issue #35.
