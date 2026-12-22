import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "./app-types";
import { inBackground } from "./background";
import { markSeen } from "./reminders";

/**
 * For a save that can move a Due point (a Service, an Odometer reading, a Baseline, a schedule or expiry
 * edit, a vehicle added or restored): once it has gone through, the owner saw the Due statuses it left, so a
 * Reminder shouldn't tell them again. Every save redirects when it goes through; a form shown again with
 * errors or a warning changed nothing, so it's skipped.
 */
export const seesDue: MiddlewareHandler<AppEnv> = async (c, next) => {
  await next();
  if (c.res.status >= 300 && c.res.status < 400) await inBackground(c, markSeen(c.env.DB, c.get("userId"), c.get("today")));
};
