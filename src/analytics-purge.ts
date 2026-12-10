import { DEFAULT_HOST } from "./analytics";
import type { Env } from "./env";

// The PostHog purge (ADR 0002): works through pending_analytics_deletions, which Account deletion fills, until
// PostHog confirms each deleted Owner's person, events and recordings are deleted.
//
// PostHog deletes events only by person, and Lejar sends events without person profiles, so each row goes in two
// stages over separate runs: a `$set` through the capture API makes PostHog create a person for the distinct_id and
// link its events to it; once the persons API finds that person, a bulk delete removes it with its events and
// recordings. The row goes only when PostHog accepts the delete.

/** Rows one run handles: each costs at most two PostHog requests, inside the cron run's subrequest limit. */
export const PURGES_PER_RUN = 5;

/** A `$set` whose person still isn't found this long after is sent again, in case PostHog dropped it. */
const RESEND_SET_AFTER_MS = 24 * 60 * 60 * 1000;

type Row = { distinct_id: string; set_sent_at: string | null };

/** What the purge sends to PostHog with: the capture host and project token, and the private API's host, project and key. */
type PostHogApi = {
  captureHost: string;
  token: string;
  apiHost: string;
  projectId: string;
  personalKey: string;
  fetchFn: typeof fetch;
};

class PostHogError extends Error {}

async function ok(res: Response, step: string): Promise<Response> {
  if (!res.ok) throw new PostHogError(`${step}: PostHog answered ${res.status}`);
  return res;
}

/** The `$set` that makes PostHog create a person for `distinctId` and link its events to it. */
async function sendSet(api: PostHogApi, distinctId: string): Promise<void> {
  await ok(
    await api.fetchFn(`${api.captureHost}/i/v0/e/`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        api_key: api.token,
        event: "$set",
        distinct_id: distinctId,
        properties: { $set: { account_deleted: true }, $geoip_disable: true },
      }),
    }),
    "$set",
  );
}

const privateHeaders = (api: PostHogApi) => ({
  authorization: `Bearer ${api.personalKey}`,
  "content-type": "application/json",
});

async function personExists(api: PostHogApi, distinctId: string): Promise<boolean> {
  const url = `${api.apiHost}/api/projects/${api.projectId}/persons/?distinct_id=${encodeURIComponent(distinctId)}`;
  const res = await ok(await api.fetchFn(url, { headers: privateHeaders(api) }), "person lookup");
  const { results } = (await res.json()) as { results?: unknown[] };
  return Array.isArray(results) && results.length > 0;
}

/** Deletes the person with `distinctId`, and their events and recordings. */
async function bulkDelete(api: PostHogApi, distinctId: string): Promise<void> {
  await ok(
    await api.fetchFn(`${api.apiHost}/api/projects/${api.projectId}/persons/bulk_delete/`, {
      method: "POST",
      headers: privateHeaders(api),
      body: JSON.stringify({ distinct_ids: [distinctId], delete_events: true, delete_recordings: true }),
    }),
    "bulk delete",
  );
}

/** One row's step: a `$set` sent, still waiting for PostHog's person, or deleted. Throws on any PostHog error. */
async function purgeOne(api: PostHogApi, row: Row, now: Date): Promise<"set_sent" | "waiting" | "deleted"> {
  if (row.set_sent_at !== null) {
    if (await personExists(api, row.distinct_id)) {
      await bulkDelete(api, row.distinct_id);
      return "deleted";
    }
    if (now.getTime() - new Date(row.set_sent_at).getTime() < RESEND_SET_AFTER_MS) return "waiting";
  }
  await sendSet(api, row.distinct_id);
  return "set_sent";
}

/**
 * The private API's host: the app host for PostHog Cloud's ingestion host (us.i.posthog.com → us.posthog.com). A
 * reverse proxy in POSTHOG_HOST would need its own mapping here.
 */
const apiHostOf = (host: string) => host.replace(".i.posthog.com", ".posthog.com");

/**
 * One run of the purge. Each row's failure is logged and counted in `attempts` (for looking into a stuck row by
 * hand), and leaves the row for the next run.
 */
export async function runAnalyticsPurge(
  env: Env,
  now: Date,
  fetchFn: typeof fetch,
  batchSize = PURGES_PER_RUN,
): Promise<void> {
  const { POSTHOG_KEY: token, POSTHOG_PROJECT_ID: projectId, POSTHOG_PERSONAL_API_KEY: personalKey } = env;
  // Without the keys nothing can be sent; the queue waits for them.
  if (!token || !projectId || !personalKey) return;
  const host = env.POSTHOG_HOST || DEFAULT_HOST;
  const api: PostHogApi = { captureHost: host, token, apiHost: apiHostOf(host), projectId, personalKey, fetchFn };
  const { results } = await env.DB.prepare(
    "SELECT distinct_id, set_sent_at FROM pending_analytics_deletions ORDER BY queued_at LIMIT ?",
  )
    .bind(batchSize)
    .all<Row>();
  for (const row of results) {
    const id = row.distinct_id;
    try {
      const outcome = await purgeOne(api, row, now);
      if (outcome === "set_sent")
        await env.DB.prepare("UPDATE pending_analytics_deletions SET set_sent_at = ? WHERE distinct_id = ?")
          .bind(now.toISOString(), id)
          .run();
      if (outcome === "deleted")
        await env.DB.prepare("DELETE FROM pending_analytics_deletions WHERE distinct_id = ?").bind(id).run();
    } catch (e) {
      // No id in the log: it is pseudonymous, but the queue is the only place it should still be.
      console.error("analytics purge: row kept for the next run", e instanceof Error ? e.message : e);
      await env.DB.prepare("UPDATE pending_analytics_deletions SET attempts = attempts + 1 WHERE distinct_id = ?")
        .bind(id)
        .run();
    }
  }
}
