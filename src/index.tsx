import { Hono } from "hono";
import { getCookie } from "hono/cookie";
import type { AppEnv } from "./app-types";
import { authRoutes, devLoginAllowed, SESSION_COOKIE } from "./auth";
import { inBackground } from "./background";
import { dashboardRoutes } from "./dashboard";
import { todayKL } from "./lib/dates";
import { verifySession } from "./session";
import { printRoutes } from "./print";
import { profileRoutes } from "./profile";
import { receiptRoutes } from "./receipts";
import type { Env } from "./env";
import { markSeen, runReminders } from "./reminders";
import { scanRoutes } from "./scan";
import { serviceRoutes } from "./services";
import { vehicleRoutes } from "./vehicles";
import { Login } from "./views/Login";
import { Privacy } from "./views/Privacy";

/** Injectable for tests: the fetch used for Google, the one used for OpenRouter, and the clock that decides "today". */
export type AppDeps = { fetchFn?: typeof fetch; aiFetch?: typeof fetch; now?: () => Date };

export function createApp(deps: AppDeps = {}) {
  const app = new Hono<AppEnv>();

  app.get("/healthz", (c) => c.text("ok"));
  app.get("/login", (c) => c.html(<Login devLogin={devLoginAllowed(c)} />));
  app.get("/privacy", (c) => c.html(<Privacy contactEmail={c.env.CONTACT_EMAIL} />));
  app.route("/", authRoutes(deps.fetchFn));

  app.use("*", async (c, next) => {
    const userId = await verifySession(getCookie(c, SESSION_COOKIE), c.env.SESSION_SECRET);
    if (userId === null) return c.redirect("/login", 302);
    c.set("userId", userId);
    c.set("today", todayKL(deps.now?.() ?? new Date()));
    await next();
    // Whatever a save changed, the owner saw the Due statuses it left: a Reminder shouldn't tell them again.
    if (c.req.method === "POST") await inBackground(c, markSeen(c.env.DB, userId, c.get("today")));
  });

  app.route("/", dashboardRoutes());
  app.route("/", vehicleRoutes());
  app.route("/", printRoutes());
  app.route("/", serviceRoutes());
  app.route("/", receiptRoutes());
  app.route("/", scanRoutes(deps.aiFetch));
  app.route("/", profileRoutes());

  return app;
}

/** Delivering a Reminder to the owner's devices comes with Web Push. Until then it fails, so nothing is marked told. */
async function sendReminder(): Promise<void> {
  throw new Error("Web Push sending isn't built yet");
}

const app = createApp();

export default {
  fetch: app.fetch,
  // Every 10 minutes from 09:00 to 10:50 in Kuala Lumpur (wrangler.jsonc), each run taking the next few owners.
  async scheduled(controller, env, ctx) {
    ctx.waitUntil(runReminders(env.DB, new Date(controller.scheduledTime), sendReminder));
  },
} satisfies ExportedHandler<Env>;
