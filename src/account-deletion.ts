import { analyticsEnabled, analyticsId } from "./analytics";
import { OWNER_VEHICLES } from "./db";
import type { Env } from "./env";
import { deleteOwnerPhotos } from "./receipts";

// Account deletion (GLOSSARY.md): an Owner permanently removing themselves and everything that belongs to them.

/**
 * Deletes every row that belongs to the Owner, in one batch: all or nothing. Most foreign keys don't cascade,
 * so child tables go first. The day's scan count (scan_quota) stays, on purpose (ADR 0005).
 * The same batch queues the PostHog purge of `purgeDistinctId`, when there is one.
 */
async function deleteOwnerRows(db: D1Database, userId: number, purgeDistinctId: string | null, now: Date) {
  const own = OWNER_VEHICLES;
  const deletes = [
    `DELETE FROM service_lines WHERE service_id IN (SELECT id FROM services WHERE ${own})`,
    `DELETE FROM odometer_readings WHERE ${own}`,
    `DELETE FROM services WHERE ${own}`,
    `DELETE FROM service_items WHERE ${own}`,
    `DELETE FROM reminder_marks WHERE ${own}`,
    "DELETE FROM vehicles WHERE user_id = ?1",
    "DELETE FROM categories WHERE user_id = ?1",
    "DELETE FROM reminder_devices WHERE user_id = ?1",
    "DELETE FROM reminder_runs WHERE user_id = ?1",
    "DELETE FROM photo_uploads WHERE user_id = ?1",
    "DELETE FROM users WHERE id = ?1",
  ].map((sql) => db.prepare(sql).bind(userId));
  const queue =
    purgeDistinctId === null
      ? []
      : [
          db
            .prepare("INSERT INTO pending_analytics_deletions (distinct_id, queued_at) VALUES (?, ?)")
            .bind(purgeDistinctId, now.toISOString()),
        ];
  await db.batch([...deletes, ...queue]);
}

const errorMessage = (e: unknown) => (e instanceof Error ? e.message : e);

/**
 * Deletes the Owner: every row, then every photo. Returns false, with nothing deleted, when the rows couldn't
 * be. The photos are best effort: once no row refers to them, the orphan cleanup sweeps up any left behind.
 * With analytics on, the Owner's PostHog purge is queued under their distinct_id (ADR 0002); the queue holds
 * nothing else about them. With analytics off nothing was ever sent, so nothing is queued. Logs carry no
 * personal data.
 */
export async function deleteAccount(env: Env, userId: number, now: Date): Promise<boolean> {
  // Worked out while the Owner it names still exists.
  const purgeDistinctId = analyticsEnabled(env) ? await analyticsId(userId, env.ANALYTICS_ID_SECRET!) : null;
  try {
    await deleteOwnerRows(env.DB, userId, purgeDistinctId, now);
  } catch (e) {
    console.error("account deletion failed", errorMessage(e));
    return false;
  }
  try {
    await deleteOwnerPhotos(env.RECEIPTS, userId);
  } catch (e) {
    console.error("account deletion: photos not deleted", errorMessage(e));
  }
  console.log("account deleted");
  return true;
}
