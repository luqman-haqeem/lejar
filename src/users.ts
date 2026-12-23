export async function upsertUser(db: D1Database, googleSub: string, email: string): Promise<number> {
  return (await signInUser(db, googleSub, email)).id;
}

/**
 * The user for a Google account, made on first sign-in; a returning one gets their email updated.
 * `created` is true only when this call made the user (a returning user keeps their created_at).
 * `sessionVersion` is what a session for them must carry.
 */
export async function signInUser(
  db: D1Database,
  googleSub: string,
  email: string,
): Promise<{ id: number; created: boolean; sessionVersion: number }> {
  const now = new Date().toISOString();
  const row = await db
    .prepare(
      `INSERT INTO users (google_sub, email, created_at) VALUES (?, ?, ?)
       ON CONFLICT (google_sub) DO UPDATE SET email = excluded.email
       RETURNING id, created_at, session_version`,
    )
    .bind(googleSub, email, now)
    .first<{ id: number; created_at: string; session_version: number }>();
  return { id: row!.id, created: row!.created_at === now, sessionVersion: row!.session_version };
}

/** The email a user signed in with, for showing on their profile. */
export async function getUserEmail(db: D1Database, userId: number): Promise<string | null> {
  const row = await db.prepare("SELECT email FROM users WHERE id = ?").bind(userId).first<{ email: string }>();
  return row?.email ?? null;
}

/** The Google account (its `sub`) a user signs in with. */
export async function getGoogleSub(db: D1Database, userId: number): Promise<string | null> {
  const row = await db.prepare("SELECT google_sub FROM users WHERE id = ?").bind(userId).first<{ google_sub: string }>();
  return row?.google_sub ?? null;
}

/** The version a user's sessions must carry to be honoured, or null if the user is gone (deleted, see ADR 0003). */
export async function getSessionVersion(db: D1Database, userId: number): Promise<number | null> {
  const row = await db
    .prepare("SELECT session_version FROM users WHERE id = ?")
    .bind(userId)
    .first<{ session_version: number }>();
  return row?.session_version ?? null;
}

/** Ends every session the user has, on all their devices. */
export async function endAllSessions(db: D1Database, userId: number): Promise<void> {
  await db.prepare("UPDATE users SET session_version = session_version + 1 WHERE id = ?").bind(userId).run();
}
