// The devices an owner turned reminders on for, and delivering a Reminder to them by Web Push.

import { Hono } from "hono";
import type { AppEnv } from "./app-types";
import type { Env } from "./env";
import { type Reminder, turnOnReminders } from "./reminders";
import { sendPush, type Vapid, vapidAuth } from "./web-push";

type DeviceRow = { id: number; endpoint: string; p256dh: string; auth: string };

/**
 * The payload a device gets: Declarative Web Push (WebKit), which Safari 18.4+ shows by itself and our service
 * worker shows everywhere else. `navigate` must be absolute, and a cron run has no request to take the origin from.
 */
const payloadOf = (r: Reminder, origin: string) =>
  JSON.stringify({ web_push: 8030, notification: { title: r.title, body: r.body, navigate: new URL(r.url, origin).href } });

/** Our VAPID keys, with the contact address push services may use to reach us. */
export const vapidOf = (env: Env): Vapid => ({
  publicKey: env.VAPID_PUBLIC_KEY,
  privateKey: env.VAPID_PRIVATE_KEY,
  subject: `mailto:${env.CONTACT_EMAIL}`,
});

/** What "Send a test reminder" sends. */
const TEST_REMINDER: Reminder = {
  title: "Lejar reminders are on",
  body: "You'll hear from Lejar here when something on your vehicles falls due.",
  url: "/",
};

export type SenderOptions = { vapid: Vapid; origin: string; fetchFn: typeof fetch; now: Date };

/**
 * Sends a Reminder to every device the owner turned reminders on for. Make one per run: it signs one VAPID token per
 * push service for the whole run, since signing costs CPU the Free plan doesn't have to spare.
 */
export function reminderSender(db: D1Database, { vapid, origin, fetchFn, now }: SenderOptions) {
  const auths = new Map<string, Promise<string>>();
  const authFor = (endpoint: string) => {
    const pushService = new URL(endpoint).origin;
    if (!auths.has(pushService)) auths.set(pushService, vapidAuth(endpoint, vapid, now));
    return auths.get(pushService)!;
  };
  return async (userId: number, reminder: Reminder): Promise<void> => {
    const { results } = await db
      .prepare("SELECT id, endpoint, p256dh, auth FROM reminder_devices WHERE user_id = ?")
      .bind(userId)
      .all<DeviceRow>();
    const payload = payloadOf(reminder, origin);
    let delivered = false;
    const failures: string[] = [];
    for (const device of results) {
      const res = await sendPush(device, payload, await authFor(device.endpoint), fetchFn).catch(
        (err: unknown) => {
          failures.push(`${new URL(device.endpoint).origin} ${err}`);
          return null;
        },
      );
      if (!res) continue;
      if (res.ok) delivered = true;
      // Gone for good (unsubscribed, expired, app removed): drop it. The owner's last one going turns reminders off.
      else if (res.status === 404 || res.status === 410)
        await db.prepare("DELETE FROM reminder_devices WHERE id = ?").bind(device.id).run();
      else failures.push(`${new URL(device.endpoint).origin} ${res.status}`);
    }
    // Once any device has it, it counts as told: telling it again would repeat it there.
    if (!delivered && failures.length) throw new Error(`no device took the Reminder: ${failures.join(", ")}`);
  };
}

/** How many devices the owner turned reminders on for. */
export async function countReminderDevices(db: D1Database, userId: number): Promise<number> {
  const row = await db.prepare("SELECT COUNT(*) AS n FROM reminder_devices WHERE user_id = ?").bind(userId).first<{ n: number }>();
  return row?.n ?? 0;
}

/** A subscription as the browser posts it (PushSubscription.toJSON()), or null if it isn't one. */
function parseSubscription(body: unknown): { endpoint: string; p256dh: string; auth: string } | null {
  const b = body as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | null;
  const { endpoint, keys } = b ?? {};
  if (typeof endpoint !== "string" || !URL.canParse(endpoint) || new URL(endpoint).protocol !== "https:") return null;
  if (typeof keys?.p256dh !== "string" || typeof keys.auth !== "string") return null;
  return { endpoint, p256dh: keys.p256dh, auth: keys.auth };
}

/**
 * Turns reminders on for a device. An owner's first device turns reminders on: what's showing today counts as seen.
 * A browser still on for another account moves to this one: signing out turns it off, but a session can also end
 * without that (signed out from another device, or expired).
 */
async function addDevice(db: D1Database, userId: number, sub: { endpoint: string; p256dh: string; auth: string }, today: string) {
  const had = await db.prepare("SELECT 1 FROM reminder_devices WHERE user_id = ? LIMIT 1").bind(userId).first();
  if (!had) await turnOnReminders(db, userId, today);
  await db
    .prepare(
      `INSERT INTO reminder_devices (user_id, endpoint, p256dh, auth, created_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth`,
    )
    .bind(userId, sub.endpoint, sub.p256dh, sub.auth, new Date().toISOString())
    .run();
}

/** The statement that turns reminders off for one of the owner's devices. An endpoint that isn't theirs is left alone. */
export const removeDevice = (db: D1Database, userId: number, endpoint: string): D1PreparedStatement =>
  db.prepare("DELETE FROM reminder_devices WHERE user_id = ? AND endpoint = ?").bind(userId, endpoint);

export function reminderRoutes(pushFetch: typeof fetch = fetch) {
  const routes = new Hono<AppEnv>();

  routes.post("/reminders/devices", async (c) => {
    const sub = parseSubscription(await c.req.json().catch(() => null));
    if (!sub) return c.text("Not a push subscription", 400);
    await addDevice(c.env.DB, c.get("userId"), sub, c.get("today"));
    return c.body(null, 204);
  });

  // Turning reminders off on this device. An owner left with none has reminders off.
  routes.post("/reminders/devices/delete", async (c) => {
    const body = (await c.req.json().catch(() => null)) as { endpoint?: unknown } | null;
    if (typeof body?.endpoint !== "string") return c.text("No endpoint", 400);
    await removeDevice(c.env.DB, c.get("userId"), body.endpoint).run();
    return c.body(null, 204);
  });

  routes.post("/reminders/test", async (c) => {
    const body = (await c.req.json().catch(() => null)) as { endpoint?: unknown } | null;
    const device = await c.env.DB.prepare(
      "SELECT endpoint, p256dh, auth FROM reminder_devices WHERE user_id = ? AND endpoint = ?",
    )
      .bind(c.get("userId"), typeof body?.endpoint === "string" ? body.endpoint : "")
      .first<DeviceRow>();
    if (!device) return c.text("Reminders aren't on for this device", 404);
    const vapid = vapidOf(c.env);
    const auth = await vapidAuth(device.endpoint, vapid, new Date());
    const res = await sendPush(device, payloadOf(TEST_REMINDER, c.env.APP_ORIGIN), auth, pushFetch);
    return res.ok ? c.body(null, 204) : c.text(`The push service answered ${res.status}`, 502);
  });

  return routes;
}
