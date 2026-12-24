import type { Context } from "hono";
import { createMiddleware } from "hono/factory";
import type { AppEnv } from "./app-types";
import { isLocal } from "./auth";

export const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/** True when the browser says one of Lejar's own pages sent this request. */
function fromOwnPage(c: Context<AppEnv>): boolean {
  const origin = c.req.header("origin");
  if (origin === undefined) return c.req.header("sec-fetch-site") === "same-origin";
  // Under `npm run dev`, APP_ORIGIN still names production, so a local page is matched against its own address.
  return origin === c.env.APP_ORIGIN || (isLocal(c) && origin === new URL(c.req.url).origin);
}

/**
 * Refuses any state-changing request that didn't come from Lejar's own pages. The session cookie's SameSite=Lax
 * doesn't cover this: other hosts under the same domain count as the same site. Hono's csrf() isn't used because
 * it lets JSON bodies through unchecked.
 */
export const originCheck = createMiddleware<AppEnv>(async (c, next) => {
  if (!SAFE_METHODS.has(c.req.method) && !fromOwnPage(c)) return c.text("Forbidden", 403);
  await next();
});
