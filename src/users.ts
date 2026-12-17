export async function upsertUser(db: D1Database, googleSub: string, email: string): Promise<number> {
  return (await signInUser(db, googleSub, email)).id;
}

/**
 * The user for a Google account, made on first sign-in; a returning one gets their email updated.
 * `created` is true only when this call made the user (a returning user keeps their created_at).
 */
export async function signInUser(
  db: D1Database,
  googleSub: string,
  email: string,
): Promise<{ id: number; created: boolean }> {
  const now = new Date().toISOString();
  const row = await db
    .prepare(
      `INSERT INTO users (google_sub, email, created_at) VALUES (?, ?, ?)
       ON CONFLICT (google_sub) DO UPDATE SET email = excluded.email
       RETURNING id, created_at`,
    )
    .bind(googleSub, email, now)
    .first<{ id: number; created_at: string }>();
  return { id: row!.id, created: row!.created_at === now };
}

/** The email a user signed in with, for showing on their profile. */
export async function getUserEmail(db: D1Database, userId: number): Promise<string | null> {
  const row = await db.prepare("SELECT email FROM users WHERE id = ?").bind(userId).first<{ email: string }>();
  return row?.email ?? null;
}

/** When a user first signed in, as an ISO timestamp in UTC. */
export async function getUserCreatedAt(db: D1Database, userId: number): Promise<string | null> {
  const row = await db.prepare("SELECT created_at FROM users WHERE id = ?").bind(userId).first<{ created_at: string }>();
  return row?.created_at ?? null;
}

/** Whether a user still exists: a session for one that doesn't (deleted, see ADR 0003) must not be honoured. */
export async function userExists(db: D1Database, userId: number): Promise<boolean> {
  return (await db.prepare("SELECT 1 FROM users WHERE id = ?").bind(userId).first()) !== null;
}
