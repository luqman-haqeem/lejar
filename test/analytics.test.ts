import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { analyticsId } from "../src/analytics";
import { getService, listServices } from "../src/db";
import { createApp } from "../src/index";
import { fakeGoogle, signInThroughGoogle } from "./fake-google";
import { makeUser, sessionHeaders } from "./helpers";

// Usage analytics (issue #31, ADR 0002): events go out through an injected fetch standing in for
// PostHog, with analytics switched on by a test key.

const KEY = "phc_test_key";
/** ANALYTICS_ID_SECRET as vitest.config.ts sets it. */
const SECRET = "test-analytics-secret";
const on: Cloudflare.Env = { ...env, POSTHOG_KEY: KEY, POSTHOG_HOST: "https://ph.test" };
const NOW = () => new Date("2026-11-18T02:00:00Z");
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 9, 9, 0xff, 0xd9]);

type Sent = { event: string; distinct_id: string; properties: Record<string, unknown>; options: Record<string, unknown> };

const READ = JSON.stringify({
  date: "2026-09-02",
  odometer_km: 52310,
  workshop: null,
  total: 245,
  lines: [
    { description: "Minyak hitam 4L", cost: 180 },
    { description: "Penapis minyak", cost: 30 },
    { description: "Wiper blade", cost: null },
  ],
});

/**
 * An app whose PostHog is `reply` (a 200 by default), recording each event sent; its OpenRouter
 * replies with `aiContent`, or fails when that's null.
 */
function setup({ reply, aiContent = READ }: { reply?: () => Response | Promise<Response>; aiContent?: string | null } = {}) {
  const sent: Sent[] = [];
  const analyticsFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init);
    expect(req.url).toBe("https://ph.test/i/v1/analytics/events");
    expect(req.headers.get("authorization")).toBe(`Bearer ${KEY}`);
    const body = await req.json<{ batch: (Sent & { uuid: string })[] }>();
    for (const { event, distinct_id, properties, options } of body.batch) sent.push({ event, distinct_id, properties, options });
    if (reply) return reply();
    return Response.json({ results: Object.fromEntries(body.batch.map((e) => [e.uuid, { result: "ok" }])) });
  }) as typeof fetch;
  const aiFetch = (async () =>
    aiContent === null
      ? new Response("error", { status: 500 })
      : Response.json({ choices: [{ message: { content: aiContent } }] })) as unknown as typeof fetch;
  const google = fakeGoogle({ sub: `sub-${crypto.randomUUID()}`, email: "new.owner@example.com", email_verified: true });
  const app = createApp({ now: NOW, aiFetch, analyticsFetch, fetchFn: google });
  return { app, sent };
}

type App = ReturnType<typeof createApp>;

async function post(app: App, path: string, user: number, fields: Record<string, string>, bindings = on) {
  return app.request(path, { method: "POST", headers: await sessionHeaders(user), body: new URLSearchParams(fields) }, bindings);
}

async function addCar(app: App, user: number, fields: Record<string, string> = {}, bindings = on): Promise<number> {
  const res = await post(app, "/vehicles", user, { type: "car", name: "Myvi", ...fields }, bindings);
  return Number(res.headers.get("location")!.match(/^\/vehicles\/(\d+)/)![1]);
}

async function scan(app: App, user: number, vehicle: number, bindings = on) {
  const form = new FormData();
  form.append("vehicle", String(vehicle));
  form.append("photo", new File([JPEG], "receipt.jpg", { type: "image/jpeg" }));
  const encoded = new Request("https://kereta.test", { method: "POST", body: form });
  const body = await encoded.arrayBuffer();
  const headers = {
    ...(await sessionHeaders(user)),
    "content-type": encoded.headers.get("content-type")!,
    "content-length": String(body.byteLength),
  };
  return app.request("/scan", { method: "POST", headers, body }, bindings);
}

/** The value of the hidden input `name` in the HTML, unescaped. */
function hidden(html: string, name: string): string | undefined {
  const raw = html.match(new RegExp(`<input type="hidden" name="${name}" value="([^"]*)"`))?.[1];
  return raw?.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
}

const only = (sent: Sent[], event: string) => sent.filter((e) => e.event === event);
const ours = (e: Sent) => Object.fromEntries(Object.entries(e.properties).filter(([k]) => !k.startsWith("$")));

describe("the analytics id", () => {
  it("is an HMAC-SHA256 of the user id under ANALYTICS_ID_SECRET, base64url: the same each time, different per user", async () => {
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(SECRET),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode("42")));
    const expected = btoa(String.fromCharCode(...mac)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    expect(await analyticsId(42, SECRET)).toBe(expected);
    expect(await analyticsId(42, SECRET)).toBe(expected);
    expect(await analyticsId(43, SECRET)).not.toBe(expected);
  });

  it("is what the Worker sends for that owner across requests, and differs between owners", async () => {
    const { app, sent } = setup();
    const [a, b] = [await makeUser(), await makeUser()];
    await addCar(app, a);
    await addCar(app, a);
    await addCar(app, b);
    const ids = only(sent, "vehicle added").map((e) => e.distinct_id);
    expect(ids).toEqual([await analyticsId(a, SECRET), ids[0], await analyticsId(b, SECRET)]);
    expect(ids[2]).not.toBe(ids[0]);
  });
});

describe("Worker events", () => {
  it("sends every event without a person profile and with GeoIP off", async () => {
    const { app, sent } = setup();
    await addCar(app, await makeUser());
    expect(sent).toHaveLength(1);
    expect(sent[0].options).toMatchObject({ process_person_profile: false });
    expect(sent[0].properties).toMatchObject({ $geoip_disable: true });
    expect(Object.keys(sent[0].properties).filter((k) => k.startsWith("$set"))).toEqual([]);
  });

  it("sends `signed up` when a Google sign-in makes a new user, and not when they come back", async () => {
    const { app, sent } = setup();
    expect((await signInThroughGoogle(app, {}, on)).status).toBe(302);
    expect(only(sent, "signed up")).toHaveLength(1);
    expect(ours(only(sent, "signed up")[0])).toEqual({});
    const user = await env.DB.prepare("SELECT id FROM users WHERE email = ?").bind("new.owner@example.com").first<{ id: number }>();
    expect(only(sent, "signed up")[0].distinct_id).toBe(await analyticsId(user!.id, SECRET));

    expect((await signInThroughGoogle(app, {}, on)).status).toBe(302);
    expect(only(sent, "signed up")).toHaveLength(1);
  });

  it("sends no `signed up` for the local dev sign-in", async () => {
    const { app, sent } = setup();
    const res = await app.request("http://localhost:8787/auth/dev", { method: "POST", headers: { origin: "http://localhost:8787" } }, { ...on, DEV_LOGIN: "1" });
    expect(res.status).toBe(302);
    expect(sent).toEqual([]);
  });

  it("sends `vehicle added` with its type when a vehicle is first saved, not when it's edited", async () => {
    const { app, sent } = setup();
    const user = await makeUser();
    const car = await addCar(app, user);
    await post(app, "/vehicles", user, { type: "motorbike", name: "Kriss" });
    await post(app, `/vehicles/${car}`, user, { type: "car", name: "Myvi lama" });
    expect(only(sent, "vehicle added").map(ours)).toEqual([{ type: "car" }, { type: "motorbike" }]);
  });

  it("sends `receipt scanned` read or not", async () => {
    for (const [aiContent, read] of [[READ, true], [null, false], ["I cannot read this receipt.", false]] as const) {
      const { app, sent } = setup({ aiContent });
      const user = await makeUser();
      expect((await scan(app, user, await addCar(app, user))).status).toBe(200);
      expect(only(sent, "receipt scanned").map(ours)).toEqual([{ read }]);
    }
  });

  it("sends `scan cap hit` naming the cap that refused, and no `receipt scanned`", async () => {
    for (const [caps, cap] of [
      [{ SCAN_CAP_PER_USER: "0" }, "per_user"],
      [{ SCAN_CAP_GLOBAL: "0" }, "global"],
    ] as const) {
      const { app, sent } = setup();
      const user = await makeUser();
      const bindings = { ...on, ...caps };
      expect((await scan(app, user, await addCar(app, user, {}, bindings), bindings)).status).toBe(429);
      expect(only(sent, "scan cap hit").map(ours)).toEqual([{ cap }]);
      expect(only(sent, "receipt scanned")).toEqual([]);
    }
  });

  it("sends `service saved` for a typed Service with source typed, whether it has km, and no counts", async () => {
    const { app, sent } = setup();
    const user = await makeUser();
    const car = await addCar(app, user);
    await post(app, "/services", user, { vehicle_id: String(car), date: "2026-09-02", odometer_km: "52310", total: "245" });
    await post(app, "/services", user, { vehicle_id: String(car), date: "2026-09-03", no_km: "1", total: "10" });
    expect(only(sent, "service saved").map(ours)).toEqual([
      { source: "typed", with_km: true },
      { source: "typed", with_km: false },
    ]);
  });

  it("sends no `service saved` when a Service is edited, or when a save is refused", async () => {
    const { app, sent } = setup();
    const user = await makeUser();
    const car = await addCar(app, user);
    await post(app, "/services", user, { vehicle_id: String(car), date: "2099-01-01", odometer_km: "5", total: "1" });
    expect(only(sent, "service saved")).toEqual([]);
    await post(app, "/services", user, { vehicle_id: String(car), date: "2026-09-02", odometer_km: "52310", total: "245" });
    const id = (await env.DB.prepare("SELECT id FROM services WHERE vehicle_id = ?").bind(car).first<{ id: number }>())!.id;
    const res = await post(app, `/services/${id}`, user, { date: "2026-09-02", odometer_km: "52310", total: "250" });
    expect(res.status).toBe(302);
    expect(only(sent, "service saved")).toHaveLength(1);
  });
});

describe("scan accuracy on `service saved`", () => {
  // The scan read the date, km, total and three lines, two with a cost: 8 fields. It couldn't read the
  // workshop or the third line's cost: 2 left blank.
  const scannedForm = async () => {
    const { app, sent } = setup();
    const user = await makeUser();
    const car = await addCar(app, user);
    const html = await (await scan(app, user, car)).text();
    const fields = {
      vehicle_id: String(car),
      receipt_key: hidden(html, "receipt_key")!,
      scan_prefill: hidden(html, "scan_prefill")!,
      date: "2026-09-02",
      odometer_km: "52,310",
      workshop: "",
      total: "245.00",
      "line.0.description": "Minyak hitam 4L",
      "line.0.cost": "180",
      "line.1.description": "Penapis minyak",
      "line.1.cost": "30.00",
      "line.2.description": "Wiper blade",
      "line.2.cost": "",
    };
    expect(fields.scan_prefill).toBeTruthy();
    return { app, sent, user, fields };
  };

  it("counts nothing changed when the scan is saved as read, however the numbers are written", async () => {
    const { app, sent, user, fields } = await scannedForm();
    expect((await post(app, "/services", user, fields)).status).toBe(302);
    expect(only(sent, "service saved").map(ours)).toEqual([
      { source: "scan", with_km: true, fields_prefilled: 8, fields_changed: 0, fields_left_blank: 2 },
    ]);
  });

  it("counts an edited total and every prefilled field of a removed line as changed; added lines don't count", async () => {
    const { app, sent, user, fields } = await scannedForm();
    const res = await post(app, "/services", user, {
      ...fields,
      total: "250",
      "line.1.remove": "1",
      "line.3.description": "Air filter",
      "line.3.cost": "40",
    });
    expect(res.status).toBe(302);
    expect(only(sent, "service saved").map(ours)).toEqual([
      { source: "scan", with_km: true, fields_prefilled: 8, fields_changed: 3, fields_left_blank: 2 },
    ]);
  });

  it("counts a line as removed whatever value its Remove box posts, as the saved Service does", async () => {
    const { app, sent, user, fields } = await scannedForm();
    // A checkbox with no value posts "on": the form leaves the line out, so the counts must too.
    const res = await post(app, "/services", user, { ...fields, total: "250", "line.1.remove": "on" });
    expect(res.status).toBe(302);
    const [{ id }] = await listServices(env.DB, user, Number(fields.vehicle_id));
    expect((await getService(env.DB, user, id))!.lines.map((l) => l.description)).toEqual(["Minyak hitam 4L", "Wiper blade"]);
    expect(only(sent, "service saved").map(ours)).toEqual([
      { source: "scan", with_km: true, fields_prefilled: 8, fields_changed: 3, fields_left_blank: 2 },
    ]);
  });

  it("keeps the counts right through a submit with errors, where removed lines are gone and the rest renumbered", async () => {
    const { app, sent, user, fields } = await scannedForm();
    const failed = await post(app, "/services", user, { ...fields, date: "2099-01-01", "line.1.remove": "1" });
    expect(failed.status).toBe(400);
    const html = await failed.text();
    expect(html).toMatch(/name="line\.1\.description"[^>]*value="Wiper blade"/);
    const res = await post(app, "/services", user, {
      vehicle_id: fields.vehicle_id,
      receipt_key: fields.receipt_key,
      scan_prefill: hidden(html, "scan_prefill")!,
      date: "2026-09-02",
      odometer_km: "52310",
      total: "250",
      "line.0.description": "Minyak hitam 4L",
      "line.0.cost": "180.00",
      "line.1.description": "Wiper blade",
      "line.1.cost": "",
    });
    expect(res.status).toBe(302);
    expect(only(sent, "service saved").map(ours)).toEqual([
      { source: "scan", with_km: true, fields_prefilled: 8, fields_changed: 3, fields_left_blank: 2 },
    ]);
  });

  it("treats a missing or tampered scan_prefill as typed, and still saves", async () => {
    for (const scan_prefill of ["", "not json", '{"service":{}}', JSON.stringify({ service: 1, lines: [], unread: -1, removed: 0 })]) {
      const { app, sent, user, fields } = await scannedForm();
      expect((await post(app, "/services", user, { ...fields, scan_prefill })).status).toBe(302);
      expect(only(sent, "service saved").map(ours)).toEqual([{ source: "typed", with_km: true }]);
    }
  });

  it("is not on a form the scan couldn't read", async () => {
    const { app, sent } = setup({ aiContent: null });
    const user = await makeUser();
    const html = await (await scan(app, user, await addCar(app, user))).text();
    expect(hidden(html, "scan_prefill")).toBeUndefined();
    expect(only(sent, "receipt scanned").map(ours)).toEqual([{ read: false }]);
  });
});

describe("a second tap on Save", () => {
  it("shows the visit the first tap saved and sends no second `service saved`", async () => {
    const { app, sent } = setup();
    const user = await makeUser();
    const html = await (await scan(app, user, await addCar(app, user))).text();
    const fields = {
      vehicle_id: hidden(html, "vehicle_id")!,
      receipt_key: hidden(html, "receipt_key")!,
      scan_prefill: hidden(html, "scan_prefill")!,
      date: "2026-09-02",
      odometer_km: "52310",
      total: "245",
    };
    expect((await post(app, "/services", user, fields)).status).toBe(302);
    const again = await post(app, "/services", user, fields);
    expect(again.headers.get("location")).toMatch(/\?stamped=\d+$/);
    expect(only(sent, "service saved")).toHaveLength(1);
  });
});

describe("what PostHog never gets", () => {
  it("no event carries the email, user id, plate, workshop, amounts, line text, notes or receipt key", async () => {
    const { app, sent } = setup();
    expect((await signInThroughGoogle(app, {}, on)).status).toBe(302);
    const email = "private.owner@example.com";
    const user = await makeUser(email);
    const car = await addCar(app, user, { plate: "WXY 9876" });
    const html = await (await scan(app, user, car)).text();
    const receiptKey = hidden(html, "receipt_key")!;
    await post(app, "/services", user, {
      vehicle_id: String(car),
      receipt_key: receiptKey,
      scan_prefill: hidden(html, "scan_prefill")!,
      date: "2026-09-02",
      odometer_km: "52310",
      workshop: "Bengkel Ah Seng",
      total: "777.70",
      notes: "Secret note about the brakes",
      "line.0.description": "Minyak hitam 4L",
      "line.0.cost": "180",
      "line.1.description": "Penapis minyak",
      "line.1.cost": "30",
      "line.2.description": "Wiper blade",
      "line.2.cost": "12.34",
    });
    await post(app, "/services", user, { vehicle_id: String(car), date: "2026-09-03", odometer_km: "52400", workshop: "Bengkel Ah Seng", total: "99.99" });

    expect(sent.map((e) => e.event).sort()).toEqual(["receipt scanned", "service saved", "service saved", "signed up", "vehicle added"]);
    const secrets = [email, "WXY 9876", "WXY9876", "Bengkel", "777", "77770", "99.99", "9999", "12.34", "1234", "Minyak", "Penapis", "Wiper", "Secret note", receiptKey, "52310", "52400", "2026-09"];
    for (const e of sent) {
      const out = JSON.stringify({ distinct_id: e.distinct_id, properties: e.properties, options: e.options });
      for (const s of secrets) expect(out).not.toContain(s);
      expect(e.distinct_id).not.toBe(String(user));
      for (const v of Object.values(ours(e))) {
        expect(["boolean", "number", "string"]).toContain(typeof v);
        if (typeof v === "number") expect(v).toBeLessThan(100);
        if (typeof v === "string") expect(["car", "motorbike", "scan", "typed", "per_user", "global"]).toContain(v);
        expect(v).not.toBe(user);
      }
    }
  });
});

describe("`data exported`", () => {
  it("is sent with no properties each time the Owner downloads their data", async () => {
    const { app, sent } = setup();
    const user = await makeUser();
    for (let i = 0; i < 2; i++) {
      const res = await app.request("/data-export", { headers: await sessionHeaders(user) }, on);
      expect(res.status).toBe(200);
      await res.arrayBuffer();
    }
    const exported = only(sent, "data exported");
    expect(exported.map(ours)).toEqual([{}, {}]);
    expect(exported[0].distinct_id).toBe(await analyticsId(user, SECRET));
  });

  it("is not sent when analytics are off", async () => {
    const { app, sent } = setup();
    const user = await makeUser();
    await (await app.request("/data-export", { headers: await sessionHeaders(user) }, env)).arrayBuffer();
    expect(sent).toEqual([]);
  });
});

describe("when PostHog is off or failing", () => {
  it("sends nothing and renders no script when POSTHOG_KEY isn't set", async () => {
    const { app, sent } = setup();
    const user = await makeUser();
    const car = await addCar(app, user, {}, env);
    await scan(app, user, car, env);
    await post(app, "/services", user, { vehicle_id: String(car), date: "2026-09-02", odometer_km: "1", total: "1" }, env);
    await signInThroughGoogle(app, {}, env);
    expect(sent).toEqual([]);
    for (const path of ["/", "/profile"]) {
      const html = await (await app.request(path, { headers: await sessionHeaders(user) }, env)).text();
      expect(html).not.toContain("posthog");
    }
    expect(await (await app.request("/login", {}, env)).text()).not.toContain("posthog");
  });

  it("still saves, signs in and scans normally when PostHog throws or answers 500", async () => {
    const replies = [
      () => {
        throw new TypeError("network down");
      },
      () => new Response("boom", { status: 500 }),
    ];
    for (const reply of replies) {
      const { app, sent } = setup({ reply });
      expect((await signInThroughGoogle(app, {}, on)).headers.get("location")).toBe("/");
      const user = await makeUser();
      const car = await addCar(app, user);
      expect(car).toBeGreaterThan(0);
      expect((await scan(app, user, car)).status).toBe(200);
      const res = await post(app, "/services", user, { vehicle_id: String(car), date: "2026-09-02", odometer_km: "1", total: "1" });
      expect(res.status).toBe(302);
      expect(res.headers.get("location")).toMatch(/^\/vehicles\/\d+\?stamped=\d+$/);
      expect(sent.length).toBeGreaterThan(0);
    }
  });
});

describe("the browser script", () => {
  it("bootstraps signed-in pages with the id the Worker uses, masked and without person profiles", async () => {
    const { app } = setup();
    const user = await makeUser();
    const id = await analyticsId(user, SECRET);
    await addCar(app, user);
    for (const path of ["/", "/profile", "/scan"]) {
      const res = await app.request(path, { headers: await sessionHeaders(user) }, on);
      expect(res.status).toBe(200);
      const html = await res.text();
      const head = html.slice(0, html.indexOf("</head>"));
      expect(head).toContain(`"bootstrap":{"distinctID":"${id}"}`);
      expect(head).toContain('"person_profiles":"never"');
      expect(head).toContain('"mask_all_text":true');
      expect(head).toContain('"mask_all_element_attributes":true');
      expect(head).toContain('"cross_subdomain_cookie":false');
      expect(head).toContain('"maskAllInputs":true');
      expect(head).toContain('"blockSelector":"img"');
      expect(head).toContain("https://ph.test/static/array.js");
      expect(head).toContain(KEY);
    }
  });

  it("stays anonymous on /login and /privacy", async () => {
    const { app } = setup();
    for (const path of ["/login", "/privacy"]) {
      const html = await (await app.request(path, {}, { ...on, POSTHOG_HOST: "https://us.i.posthog.com" })).text();
      expect(html).toContain("https://us-assets.i.posthog.com/static/array.js");
      expect(html).not.toContain("bootstrap");
      expect(html).toContain('"persistence":"memory"');
    }
  });
});

describe("the feedback link", () => {
  it("is on the profile page, with no mailto and no contact address", async () => {
    const { app } = setup();
    const html = await (await app.request("/profile", { headers: await sessionHeaders(await makeUser()) }, on)).text();
    const link = html.match(/<(\w+)[^>]*id="feedback-link"[^>]*>[\s\S]*?<\/\1>/)?.[0];
    expect(link).toContain("Report a problem / suggest something");
    expect(link).not.toContain("mailto:");
    expect(link).not.toContain(env.CONTACT_EMAIL);
  });
});

describe("the privacy page", () => {
  it("names PostHog and what it does and doesn't get, and no longer says there's no tracking", async () => {
    const html = await (await setup().app.request("/privacy", {}, env)).text();
    expect(html).not.toMatch(/no tracking/i);
    expect(html).not.toContain("Everything is stored on Cloudflare");
    expect(html).toContain("PostHog");
    for (const text of ["neither your email address nor your account", "pages that you open", "text on the screen hidden", "you corrected", "approximate state", "never sent your email address, plates, workshops, amounts, notes or receipt photos"]) {
      expect(html).toContain(text);
    }
  });
});
