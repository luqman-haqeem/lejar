import { runAnalyticsPurge } from "./analytics-purge";
import { pruneDailyCounts } from "./db";
import type { Env } from "./env";
import { todayKL } from "./lib/dates";
import { reminderSender, vapidOf } from "./reminder-devices";
import { runReminders } from "./reminders";

/** Injectable for tests: the fetch Web Push goes out through, and the one PostHog requests go out through. */
export type ScheduledDeps = { pushFetch?: typeof fetch; analyticsFetch?: typeof fetch };

/**
 * One cron run (wrangler.jsonc): the morning's Reminders, and alongside them the PostHog purge of deleted Owners
 * and the pruning of past days' counts of scans (ADR 0005) and photo uploads. They run side by side, and a failure
 * of either of those two is logged here so it never reaches Reminders.
 */
export async function runScheduled(env: Env, now: Date, { pushFetch = fetch, analyticsFetch = fetch }: ScheduledDeps = {}) {
  const send = reminderSender(env.DB, { vapid: vapidOf(env), origin: env.APP_ORIGIN, fetchFn: pushFetch, now });
  const purge = runAnalyticsPurge(env, now, analyticsFetch).catch((e) =>
    console.error("analytics purge failed", e instanceof Error ? e.message : e),
  );
  const prune = pruneDailyCounts(env.DB, todayKL(now)).catch((e) =>
    console.error("daily count pruning failed", e instanceof Error ? e.message : e),
  );
  await Promise.all([runReminders(env.DB, now, send), purge, prune]);
}
