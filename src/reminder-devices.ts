// The devices an owner turned reminders on for, and delivering a Reminder to them by Web Push.

import { Hono } from "hono";
import type { AppEnv } from "./app-types";
import { fromB64url } from "./encoding";
import type { Env } from "./env";
import { type Reminder, turnOnReminders } from "./reminders";
import { isPushEndpoint, sendPush, type Vapid, vapidAuth } from "./web-push";

/** How many devices an owner can have reminders on for. Turning on one more replaces the oldest. */
export const MAX_DEVICES = 5;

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
 * Sends a Reminder to the devices the owner turned reminders on for: the newest MAX_DEVICES, should more rows than
 * that ever be saved, so no owner can use up a run. Make one per run: it signs one VAPID token per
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
      .prepare("SELECT id, endpoint, p256dh, auth FROM reminder_devices WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT ?")
      .bind(userId, MAX_DEVICES)
      .all<DeviceRow>();
    const payload = payloadOf(reminder, origin);
    const drop = (device: DeviceRow) => db.prepare("DELETE FROM reminder_devices WHERE id = ?").bind(device.id).run();
    let delivered = false;
    const failures: string[] = [];
    for (const device of results) {
      // Saved before endpoints were checked: it was never a browser's.
      if (!isPushEndpoint(device.endpoint)) {
        await drop(device);
        continue;
      }
      const res = await sendPush(device, payload, await authFor(device.endpoint), fetchFn).catch(
        (err: unknown) => {
          failures.push(`${new URL(device.endpoint).origin} ${err}`);
          return null;
        },
      );
      if (!res) continue;
      if (res.ok) delivered = true;
      // Gone for good (unsubscribed, expired, app removed): drop it. The owner's last one going turns reminders off.
      else if (res.status === 404 || res.status === 410) await drop(device);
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

/** Far longer than any push service's endpoints. */
const MAX_ENDPOINT = 2048;

/**
 * Whether a string is base64url, padded or not, for exactly `length` bytes, the first of them `first` when given.
 * Checks the size before decoding.
 */
function isKeyOf(length: number, key: unknown, first?: number): key is string {
  if (typeof key !== "string" || key.length > Math.ceil(length / 3) * 4 || !/^[\w-]+={0,2}$/.test(key)) return false;
  const bytes = fromB64url(key);
  return bytes?.length === length && (first === undefined || bytes.charCodeAt(0) === first);
}

/** A subscription as the browser posts it (PushSubscription.toJSON()), or null if it isn't one. */
function parseSubscription(body: unknown): { endpoint: string; p256dh: string; auth: string } | null {
  const b = body as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | null;
  const { endpoint, keys } = b ?? {};
  if (typeof endpoint !== "string" || endpoint.length > MAX_ENDPOINT || !isPushEndpoint(endpoint)) return null;
  // An uncompressed P-256 point (it starts with 0x04) and a 16-byte secret: RFC 8291 §3.1-3.2.
  if (!isKeyOf(65, keys?.p256dh, 0x04) || !isKeyOf(16, keys?.auth)) return null;
  return { endpoint, p256dh: keys.p256dh, auth: keys.auth };
}

/**
 * Turns reminders on for a device. An owner's first device turns reminders on: what's showing today counts as seen.
 * A browser still on for another account moves to this one, as its newest device: signing out turns every device off,
 * but a session that only expires leaves its device on. Past MAX_DEVICES the oldest is dropped, so a new phone never
 * has to wait for an old one.
 */
async function addDevice(db: D1Database, userId: number, sub: { endpoint: string; p256dh: string; auth: string }, today: string) {
  const had = await db.prepare("SELECT 1 FROM reminder_devices WHERE user_id = ? LIMIT 1").bind(userId).first();
  if (!had) await turnOnReminders(db, userId, today);
  await db.batch([
    db
      .prepare(
        `INSERT INTO reminder_devices (user_id, endpoint, p256dh, auth, created_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth,
           created_at = CASE WHEN user_id = excluded.user_id THEN created_at ELSE excluded.created_at END`,
      )
      .bind(userId, sub.endpoint, sub.p256dh, sub.auth, new Date().toISOString()),
    // The device just turned on is always kept, even when it shares its created_at with others.
    db
      .prepare(
        `DELETE FROM reminder_devices WHERE user_id = ?1 AND id NOT IN (
           SELECT id FROM reminder_devices WHERE user_id = ?1
           ORDER BY endpoint = ?2 DESC, created_at DESC, id DESC LIMIT ?3)`,
      )
      .bind(userId, sub.endpoint, MAX_DEVICES),
  ]);
}

/** The statement that turns reminders off for one of the owner's devices. An endpoint that isn't theirs is left alone. */
export const removeDevice = (db: D1Database, userId: number, endpoint: string): D1PreparedStatement =>
  db.prepare("DELETE FROM reminder_devices WHERE user_id = ? AND endpoint = ?").bind(userId, endpoint);

/** The statement that turns reminders off on all of the owner's devices. */
export const removeAllDevices = (db: D1Database, userId: number): D1PreparedStatement =>
  db.prepare("DELETE FROM reminder_devices WHERE user_id = ?").bind(userId);

export function reminderRoutes(pushFetch: typeof fetch = fetch) {
  const routes = new Hono<AppEnv>();

  routes.post("/reminders/devices", async (c) => {
    const sub = parseSubscription(await c.req.json().catch(() => null));
    if (!sub) return c.text("Not a push subscription", 400);
    await addDevice(c.env.DB, c.get("userId"), sub, c.get("today"));
    return c.body(null, 204);
  });

  // Whether reminders are on for this device and this owner. The browser can't tell: its push subscription outlives a
  // sign-out on another device, and may be from someone else's account.
  routes.post("/reminders/devices/check", async (c) => {
    const body = (await c.req.json().catch(() => null)) as { endpoint?: unknown } | null;
    if (typeof body?.endpoint !== "string") return c.text("No endpoint", 400);
    const row = await c.env.DB.prepare("SELECT 1 FROM reminder_devices WHERE user_id = ? AND endpoint = ?")
      .bind(c.get("userId"), body.endpoint)
      .first();
    return c.json({ on: row !== null });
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
    if (!device || !isPushEndpoint(device.endpoint)) return c.text("Reminders aren't on for this device", 404);
    const vapid = vapidOf(c.env);
    const auth = await vapidAuth(device.endpoint, vapid, new Date());
    const res = await sendPush(device, payloadOf(TEST_REMINDER, c.env.APP_ORIGIN), auth, pushFetch);
    return res.ok ? c.body(null, 204) : c.text(`The push service answered ${res.status}`, 502);
  });

  return routes;
}
