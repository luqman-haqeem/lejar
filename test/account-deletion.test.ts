import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { analyticsId } from "../src/analytics";
import { addReading, createService, createVehicle, listItems, setVehiclePhoto } from "../src/db";
import { createApp } from "../src/index";
import { verifySession } from "../src/session";
import { cookieValue, fakeGoogle, signInThroughGoogle } from "./fake-google";
import { makeUser, postForm, sessionHeaders } from "./helpers";

// Account deletion (issue #42): Delete my account on Profile, confirmed by typing "delete", removes every
// row and photo that belongs to the Owner and queues the PostHog purge.

const app = createApp({ now: () => new Date("2026-11-18T02:00:00Z") });
/** Bindings with analytics on: vitest.config.ts sets ANALYTICS_ID_SECRET but leaves POSTHOG_KEY empty. */
const analyticsOn: Cloudflare.Env = { ...env, POSTHOG_KEY: "phc_test_key", POSTHOG_HOST: "https://ph.test" };

/** Confirms the deletion as the Owner, against `bindings`. */
async function confirmDeletion(user: number, bindings: Cloudflare.Env = env, word = "delete") {
  return app.request(
    "/account/delete",
    { method: "POST", headers: await sessionHeaders(user), body: new URLSearchParams({ confirm: word }) },
    bindings,
  );
}

/** Stores a photo in R2 under the Owner's prefix and returns its key. */
async function putPhoto(prefix: "receipts" | "vehicle-photos", userId: number) {
  const key = `${prefix}/${userId}/${crypto.randomUUID()}.jpg`;
  await env.RECEIPTS.put(key, new Uint8Array([0xff, 0xd8, 0xff, 0xd9]));
  return key;
}

/**
 * An Owner with something in every table: a vehicle with a Vehicle photo, its schedule, a Service with a
 * receipt, a line that resets a Schedule item and uses an own Category, a manual reading, reminder marks,
 * a reminder device, a reminder run and scan usage.
 */
async function ownerWithEverything(email = "owner@example.com") {
  const user = await makeUser(email);
  const vehicle = await createVehicle(env.DB, user, {
    type: "car",
    name: "Myvi",
    plate: "WXY 1234",
    make: "Perodua",
    model: "Myvi",
    year: 2019,
    roadtax_expiry: "2027-03-01",
    insurance_expiry: null,
    insurer: "",
  });
  await setVehiclePhoto(env.DB, user, vehicle, await putPhoto("vehicle-photos", user));
  const [oil] = await listItems(env.DB, user, vehicle);
  await createService(env.DB, user, vehicle, {
    date: "2026-03-14",
    odometer_km: 52000,
    workshop: "Ah Seng",
    total_sen: 18000,
    notes: "",
    receipt_key: await putPhoto("receipts", user),
    lines: [
      {
        description: "Minyak hitam",
        cost_sen: 18000,
        service_item_id: oil.id,
        part_brand: null,
        part_spec: null,
        part_position: null,
        warranty_until: null,
        category: "Dashcam",
      },
    ],
    new_categories: ["Dashcam"],
  });
  await addReading(env.DB, user, vehicle, "2026-05-01", 55000);
  await env.DB.batch([
    env.DB.prepare("INSERT INTO reminder_marks (vehicle_id, subject, due_point, level) VALUES (?, 'roadtax', '2027-03-01', 0)").bind(vehicle),
    env.DB.prepare(
      "INSERT INTO reminder_devices (user_id, endpoint, p256dh, auth, created_at) VALUES (?, ?, 'p', 'a', '2026-11-01')",
    ).bind(user, `https://push.example/${crypto.randomUUID()}`),
    env.DB.prepare("INSERT INTO reminder_runs (user_id, last_day) VALUES (?, '2026-11-17')").bind(user),
    env.DB.prepare("INSERT INTO scan_usage (user_id, date, count) VALUES (?, '2026-11-17', 2)").bind(user),
  ]);
  return user;
}

/** The ids of the Owner's vehicles and Services, read before a deletion so orphans would still be counted after. */
async function idsOf(user: number) {
  const ids = async (sql: string) =>
    (await env.DB.prepare(sql).bind(user).all<{ id: number }>()).results.map((r) => r.id).join(",") || "NULL";
  return {
    vehicles: await ids("SELECT id FROM vehicles WHERE user_id = ?"),
    services: await ids("SELECT s.id FROM services s JOIN vehicles v ON v.id = s.vehicle_id WHERE v.user_id = ?"),
  };
}

/** Every table that holds an Owner's rows. A new one must be added here, and to the deletion. */
const OWNED_TABLES = [
  "users",
  "vehicles",
  "service_items",
  "services",
  "service_lines",
  "odometer_readings",
  "reminder_marks",
  "categories",
  "scan_usage",
  "reminder_devices",
  "reminder_runs",
] as const;
type OwnedTable = (typeof OWNED_TABLES)[number];

/** How many rows in each table belong to the Owner whose vehicles and Services are `ids`. */
async function rowsOf(user: number, ids: Awaited<ReturnType<typeof idsOf>>) {
  const own = `vehicle_id IN (${ids.vehicles})`;
  const counts: Record<OwnedTable, string> = {
    users: "SELECT COUNT(*) AS n FROM users WHERE id = ?1",
    vehicles: "SELECT COUNT(*) AS n FROM vehicles WHERE user_id = ?1",
    service_items: `SELECT COUNT(*) AS n FROM service_items WHERE ${own}`,
    services: `SELECT COUNT(*) AS n FROM services WHERE ${own}`,
    service_lines: `SELECT COUNT(*) AS n FROM service_lines WHERE service_id IN (${ids.services})`,
    odometer_readings: `SELECT COUNT(*) AS n FROM odometer_readings WHERE ${own}`,
    reminder_marks: `SELECT COUNT(*) AS n FROM reminder_marks WHERE ${own}`,
    categories: "SELECT COUNT(*) AS n FROM categories WHERE user_id = ?1",
    scan_usage: "SELECT COUNT(*) AS n FROM scan_usage WHERE user_id = ?1",
    reminder_devices: "SELECT COUNT(*) AS n FROM reminder_devices WHERE user_id = ?1",
    reminder_runs: "SELECT COUNT(*) AS n FROM reminder_runs WHERE user_id = ?1",
  };
  const rows: Record<string, number> = {};
  for (const [table, sql] of Object.entries(counts)) rows[table] = await count(sql, ...(sql.includes("?1") ? [user] : []));
  return rows;
}

/** The keys under the Owner's receipt and Vehicle photo prefixes. */
async function photosOf(user: number) {
  const keys: string[] = [];
  for (const prefix of ["receipts", "vehicle-photos"]) {
    keys.push(...(await env.RECEIPTS.list({ prefix: `${prefix}/${user}/` })).objects.map((o) => o.key));
  }
  return keys;
}

async function count(sql: string, ...params: unknown[]) {
  return (await env.DB.prepare(sql).bind(...params).first<{ n: number }>())!.n;
}

describe("the confirm page", () => {
  it("is linked from Profile and offers the download first", async () => {
    const user = await makeUser();
    const profile = await (await app.request("/profile", { headers: await sessionHeaders(user) }, env)).text();
    expect(profile).toContain('href="/account/delete"');

    const res = await app.request("/account/delete", { headers: await sessionHeaders(user) }, env);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('href="/data-export"');
    expect(html).toContain('action="/account/delete"');
    expect(html).toContain('name="confirm"');
    expect(html).not.toContain("PostHog");

    const withAnalytics = await app.request("/account/delete", { headers: await sessionHeaders(user) }, analyticsOn);
    expect(await withAnalytics.text()).toContain("the usage data Lejar sent to PostHog");
  });

  it("deletes nothing and shows an error when the word isn't delete", async () => {
    const user = await makeUser();
    for (const word of ["", "delet", "yes"]) {
      const res = await postForm(app, "/account/delete", user, { confirm: word });
      expect(res.status).toBe(400);
      expect(await res.text()).toContain("Type delete to confirm");
      expect(await count("SELECT COUNT(*) AS n FROM users WHERE id = ?", user)).toBe(1);
    }
  });
});

describe("deleting the account", () => {
  it("knows every table that can hold an Owner's rows", async () => {
    // Any table keyed to a user, vehicle or Service holds an Owner's rows, so deletion must clear it.
    const { results } = await env.DB.prepare(
      `SELECT DISTINCT m.name FROM sqlite_master m, pragma_table_info(m.name) c
       WHERE m.type = 'table' AND c.name IN ('user_id', 'vehicle_id', 'service_id')`,
    ).all<{ name: string }>();
    const keyed = results.map((r) => r.name).filter((name) => !name.startsWith("_cf_"));
    expect([...keyed, "users"].sort()).toEqual([...OWNED_TABLES].sort());
  });

  it("leaves no row of the Owner's in any table, and another Owner's rows untouched", async () => {
    const user = await ownerWithEverything();
    const other = await ownerWithEverything("other@example.com");
    const [ids, otherIds] = [await idsOf(user), await idsOf(other)];
    const otherBefore = await rowsOf(other, otherIds);
    expect(Object.values(await rowsOf(user, ids)).every((n) => n > 0)).toBe(true);

    const res = await postForm(app, "/account/delete", user, { confirm: "  Delete " });
    expect(res.status).toBe(200);

    expect(Object.values(await rowsOf(user, ids)).every((n) => n === 0)).toBe(true);
    expect(await rowsOf(other, otherIds)).toEqual(otherBefore);
  });

  it("clears the cookie and shows the goodbye page, after which the old cookie goes to sign-in", async () => {
    const user = await makeUser();
    const res = await postForm(app, "/account/delete", user, { confirm: "delete" });
    expect(res.status).toBe(200);
    const cleared = res.headers.get("set-cookie") ?? "";
    expect(cleared).toMatch(/^lejar_session=;/);
    expect(cleared).toContain("Max-Age=0");
    const html = await res.text();
    expect(html).toContain("Account deleted");
    expect(html).toContain('href="/login"');

    const again = await app.request("/", { headers: await sessionHeaders(user) }, env);
    expect(again.status).toBe(302);
    expect(again.headers.get("location")).toBe("/login");
  });

  it("empties the Owner's photo prefixes and leaves another Owner's photos", async () => {
    const user = await ownerWithEverything();
    // An upload whose form was never saved, referenced by no row, goes too.
    await putPhoto("receipts", user);
    const other = await ownerWithEverything("other@example.com");
    const otherPhotos = await photosOf(other);
    expect(await photosOf(user)).toHaveLength(3);

    await postForm(app, "/account/delete", user, { confirm: "delete" });

    expect(await photosOf(user)).toEqual([]);
    expect(await photosOf(other)).toEqual(otherPhotos);
  });

  it("still deletes the account when R2 fails", async () => {
    const user = await ownerWithEverything();
    const failing = new Proxy(env.RECEIPTS, {
      get: (bucket, prop) =>
        prop === "delete" || prop === "list"
          ? () => Promise.reject(new Error("R2 down"))
          : Reflect.get(bucket, prop).bind(bucket),
    });
    const res = await confirmDeletion(user, { ...env, RECEIPTS: failing });
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("Account deleted");
    expect(await count("SELECT COUNT(*) AS n FROM users WHERE id = ?", user)).toBe(0);
  });
});

describe("the PostHog purge queue", () => {
  /** ANALYTICS_ID_SECRET as vitest.config.ts sets it. */
  const SECRET = "test-analytics-secret";
  const queued = async () =>
    (await env.DB.prepare("SELECT * FROM pending_analytics_deletions").all<Record<string, unknown>>()).results;

  it("queues the Owner's analytics id, never their user id or email", async () => {
    const user = await makeUser("queued@example.com");
    const id = await analyticsId(user, SECRET);
    await confirmDeletion(user, analyticsOn);

    const row = (await queued()).find((r) => r.distinct_id === id);
    expect(row).toEqual({ distinct_id: id, queued_at: "2026-11-18T02:00:00.000Z", set_sent_at: null, attempts: 0 });
    expect(Object.values(row!)).not.toContain(user);
    expect(Object.values(row!)).not.toContain(String(user));
    expect(Object.values(row!)).not.toContain("queued@example.com");
  });

  // Off is either half missing: with no project key no event was ever sent, so there is nothing to purge.
  for (const [off, bindings] of [
    ["no project key", env],
    ["no id secret", { ...analyticsOn, ANALYTICS_ID_SECRET: "" }],
  ] as const) {
    it(`queues nothing when analytics are off (${off})`, async () => {
      const before = (await queued()).length;
      const user = await makeUser();
      const res = await confirmDeletion(user, bindings);
      expect(res.status).toBe(200);
      expect(await queued()).toHaveLength(before);
      expect(await count("SELECT COUNT(*) AS n FROM users WHERE id = ?", user)).toBe(0);
    });
  }
});

describe("a deletion that fails", () => {
  it("deletes nothing, queues nothing and shows an error", async () => {
    const user = await ownerWithEverything();
    const ids = await idsOf(user);
    const before = await rowsOf(user, ids);
    const queuedBefore = await count("SELECT COUNT(*) AS n FROM pending_analytics_deletions");
    const failing = new Proxy(env.DB, {
      get: (db, prop) =>
        prop === "batch" ? () => Promise.reject(new Error("D1 down")) : Reflect.get(db, prop).bind(db),
    });
    const res = await confirmDeletion(user, { ...analyticsOn, DB: failing });
    expect(res.status).toBe(500);
    expect(await res.text()).toContain("nothing was deleted");
    expect(res.headers.get("set-cookie")).toBeNull();
    expect(await rowsOf(user, ids)).toEqual(before);
    expect(await photosOf(user)).toHaveLength(2);
    expect(await count("SELECT COUNT(*) AS n FROM pending_analytics_deletions")).toBe(queuedBefore);
  });
});

describe("after the deletion", () => {
  it("resets the browser's analytics id on the goodbye page and sends no event", async () => {
    const sent: Request[] = [];
    const analyticsFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      sent.push(new Request(input, init));
      return Response.json({});
    }) as typeof fetch;
    const tracked = createApp({ analyticsFetch });
    const user = await makeUser();
    const id = await analyticsId(user, "test-analytics-secret");
    const res = await tracked.request(
      "/account/delete",
      { method: "POST", headers: await sessionHeaders(user), body: new URLSearchParams({ confirm: "delete" }) },
      analyticsOn,
    );
    const html = await res.text();
    expect(html).toContain("Account deleted");
    expect(html).toContain("posthog.reset(");
    expect(html).not.toContain(id);
    expect(sent).toEqual([]);
  });

  it("has no reset script when analytics are off", async () => {
    const res = await postForm(app, "/account/delete", await makeUser(), { confirm: "delete" });
    expect(await res.text()).not.toContain("posthog");
  });

  it("gives the same Google account a new, empty Owner with a higher id", async () => {
    const google = { sub: `sub-${crypto.randomUUID()}`, email: "returning@example.com", email_verified: true };
    const signingIn = createApp({ fetchFn: fakeGoogle(google) });
    const signIn = async () =>
      (await verifySession(cookieValue(await signInThroughGoogle(signingIn), "lejar_session"), env.SESSION_SECRET))!;

    const first = await signIn();
    await createVehicle(env.DB, first, {
      type: "car",
      name: "Myvi",
      plate: "",
      make: "",
      model: "",
      year: null,
      roadtax_expiry: null,
      insurance_expiry: null,
      insurer: "",
    });
    await postForm(app, "/account/delete", first, { confirm: "delete" });

    const second = await signIn();
    expect(second).toBeGreaterThan(first);
    expect(await count("SELECT COUNT(*) AS n FROM vehicles WHERE user_id = ?", second)).toBe(0);
  });
});
