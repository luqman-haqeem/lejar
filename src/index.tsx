import { Hono } from "hono";
import { pageScript } from "./analytics";
import type { AppEnv } from "./app-types";
import { authRoutes, clearUnprefixedSession, devLoginAllowed, leaveSession, sessionCookie, signOutRoutes } from "./auth";
import { bodyLimit } from "./body-limit";
import { dashboardRoutes } from "./dashboard";
import { todayKL } from "./lib/dates";
import { verifySession } from "./session";
import { originCheck } from "./origin-check";
import { printRoutes } from "./print";
import { profileRoutes } from "./profile";
import { receiptRoutes } from "./receipts";
import type { Env } from "./env";
import { reminderRoutes } from "./reminder-devices";
import { scanRoutes } from "./scan";
import { runScheduled } from "./scheduled";
import { serviceRoutes } from "./services";
import { getSessionVersion } from "./users";
import { vehicleRoutes } from "./vehicles";
import { Home } from "./views/Home";
import { Login } from "./views/Login";
import { Privacy } from "./views/legal/Privacy";
import { PrivacyMs } from "./views/legal/PrivacyMs";
import { Terms } from "./views/legal/Terms";
import { TermsMs } from "./views/legal/TermsMs";

/**
 * Injectable for tests: the fetch used for Google, the one used for OpenRouter, the one used for Web
 * Push, the one PostHog events go out through, and the clock that decides "today".
 */
export type AppDeps = {
  fetchFn?: typeof fetch;
  aiFetch?: typeof fetch;
  pushFetch?: typeof fetch;
  analyticsFetch?: typeof fetch;
  now?: () => Date;
};

export function createApp(deps: AppDeps = {}) {
  const app = new Hono<AppEnv>();

  // Lejar moved from workers.dev to APP_ORIGIN: send old links, bookmarks and Home Screen apps to the same page
  // there. Static files (public/) are served before the Worker runs, so the old service worker keeps loading.
  app.use("*", async (c, next) => {
    const url = new URL(c.req.url);
    if (!url.hostname.endsWith(".workers.dev")) return next();
    // Set part by part: resolved as a relative URL, a path starting with // would name another host.
    const to = new URL(c.env.APP_ORIGIN);
    to.pathname = url.pathname;
    to.search = url.search;
    return c.redirect(to.href, c.req.method === "GET" || c.req.method === "HEAD" ? 301 : 308);
  });

  // Before every route, the signed-out ones included: /logout and /auth/dev change state too. After the redirect
  // above, which changes nothing.
  app.use("*", originCheck);
  app.use("*", bodyLimit);

  // Every HTML page gets the posthog-js loader in <head> (when analytics are on): bootstrapped with the
  // owner's id once the guard below has signed them in, anonymous on /login, /privacy and the like.
  app.use("*", async (c, next) => {
    if (deps.analyticsFetch) c.set("analyticsFetch", deps.analyticsFetch);
    await next();
    if (!c.res.headers.get("content-type")?.startsWith("text/html")) return;
    const script = await pageScript(c);
    if (script === null) return;
    c.res = new HTMLRewriter()
      .on("head", { element: (head) => void head.append(`<script>${script}</script>`, { html: true }) })
      .transform(c.res);
  });

  app.get("/healthz", (c) => c.text("ok"));
  app.get("/login", (c) => c.html(<Login devLogin={devLoginAllowed(c)} />));
  app.get("/terms", (c) => c.html(<Terms contactEmail={c.env.CONTACT_EMAIL} />));
  app.get("/ms/terms", (c) => c.html(<TermsMs contactEmail={c.env.CONTACT_EMAIL} />));
  app.get("/privacy", (c) => c.html(<Privacy contactEmail={c.env.CONTACT_EMAIL} />));
  app.get("/ms/privacy", (c) => c.html(<PrivacyMs contactEmail={c.env.CONTACT_EMAIL} />));
  app.route("/", authRoutes(deps.fetchFn));

  app.use("*", async (c, next) => {
    clearUnprefixedSession(c);
    const session = await verifySession(sessionCookie(c), c.env.SESSION_SECRET);
    // A missing or invalid session has nothing more worth clearing. Signed out, / is the public homepage.
    if (session === null) return c.req.path === "/" ? c.html(<Home />) : c.redirect("/login", 302);
    // A validly signed cookie can outlive its session or its Owner (ADR 0003): one signed out of has an old version,
    // and a deleted Owner has none. Clear it rather than honour it.
    if ((await getSessionVersion(c.env.DB, session.userId)) !== session.version) return leaveSession(c);
    c.set("userId", session.userId);
    c.set("today", todayKL(deps.now?.() ?? new Date()));
    await next();
  });

  app.route("/", signOutRoutes());
  app.route("/", dashboardRoutes());
  app.route("/", vehicleRoutes());
  app.route("/", printRoutes());
  app.route("/", serviceRoutes());
  app.route("/", receiptRoutes());
  app.route("/", scanRoutes(deps.aiFetch));
  app.route("/", profileRoutes(deps.now));
  app.route("/", reminderRoutes(deps.pushFetch));

  return app;
}

const app = createApp();

export default {
  fetch: app.fetch,
  // Every 10 minutes from 09:00 to 10:50 in Kuala Lumpur (wrangler.jsonc): Reminders for the next few owners, and
  // the PostHog purge of the next few deleted Owners. Past days' scan and photo upload counts are deleted too.
  async scheduled(controller, env, ctx) {
    ctx.waitUntil(runScheduled(env, new Date(controller.scheduledTime)));
  },
} satisfies ExportedHandler<Env>;
