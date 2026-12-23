# Account ids are never reused, and a session needs a living Owner

Sessions are signed cookies carrying the user id and a version (below), and the PostHog `distinct_id` is an HMAC of that id (ADR 0002). Once Account deletion exists, a plain SQLite `INTEGER PRIMARY KEY` would hand a deleted newest Owner's id to the next sign-up, so the deleted Owner's leftover cookie would open a stranger's account, and the stranger's usage events would join the deleted Owner's under one `distinct_id` (PostHog warns against reusing a deleted distinct id). So `users.id` is `AUTOINCREMENT`, which never hands an id out twice, and the session guard also rejects a cookie whose user row is gone, clearing it and sending the browser to `/login`.

A session also ends when its Owner signs out. The cookie carries the Owner's `session_version`, the guard's lookup reads the current one and rejects a cookie with any other, and signing out adds one. So signing out ends the Owner's sessions on every device, and the button says so. We chose that over a table of sessions, which could end just one, because it needs no new owned table and no extra read. A cookie from before versions existed counts as version 0, so adding them signed no one out. Signing out also turns Reminders off on every device, in the same batch, so an ended session's browser stops hearing what's due.

The session and Google sign-in cookies are named with the `__Host-` prefix, because Lejar shares its parent domain with other hosts, and any of them could otherwise plant a cookie of the same name: someone else's validly signed session, say. Cookies without the prefix are never read, so introducing it signed everyone out once. Only plain-http local dev uses the bare names.

Consequences: rebuilding `users` with `AUTOINCREMENT` is a table-rebuild migration, and the guard adds a user lookup to every signed-in request. Dropping either half reopens the hole: `AUTOINCREMENT` alone still lets a deleted Owner's cookie reach pages for an id that no longer exists, and the guard alone can't stop ids being reused.

See issue #35.
