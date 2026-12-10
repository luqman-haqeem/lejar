import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { runAnalyticsPurge } from "../src/analytics-purge";
import { createVehicle } from "../src/db";
import { turnOnReminders } from "../src/reminders";
import { runScheduled } from "../src/scheduled";
import { makeUser } from "./helpers";
import { addDevice, pushService } from "./push";

/** Bindings with analytics on and a personal API key for the Lejar project. */
const purgeOn: Cloudflare.Env = {
  ...env,
  POSTHOG_KEY: "phc_test_key",
  POSTHOG_HOST: "https://ph.test",
  POSTHOG_PERSONAL_API_KEY: "phx_test_personal_key",
  POSTHOG_PROJECT_ID: "803286",
};

type Sent = { method: string; url: URL; headers: Headers; body: unknown };

/**
 * A fake PostHog: the capture API, the persons lookup and bulk delete. `persons` are the distinct_ids it has a
 * person for; `fail` names a step that answers 500.
 */
function fakePostHog({ persons = [] as string[], fail = null as "capture" | "lookup" | "delete" | null } = {}) {
  const sent: Sent[] = [];
  const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    const body = req.method === "POST" ? await req.json() : null;
    sent.push({ method: req.method, url, headers: req.headers, body });
    const step =
      url.pathname === "/i/v0/e/"
        ? "capture"
        : url.pathname === "/api/projects/803286/persons/bulk_delete/"
          ? "delete"
          : url.pathname === "/api/projects/803286/persons/"
            ? "lookup"
            : null;
    if (step === null) return new Response("not found", { status: 404 });
    if (step === fail) return new Response("boom", { status: 500 });
    if (step === "lookup") {
      const id = url.searchParams.get("distinct_id")!;
      const results = persons.includes(id) ? [{ id: 1, uuid: "person-uuid", distinct_ids: [id] }] : [];
      return Response.json({ results });
    }
    return new Response(step === "delete" ? null : JSON.stringify({ status: 1 }), { status: step === "delete" ? 202 : 200 });
  }) as typeof fetch;
  const of = (step: "capture" | "lookup" | "delete") =>
    sent.filter((s) =>
      step === "capture"
        ? s.url.pathname === "/i/v0/e/"
        : step === "delete"
          ? s.url.pathname.endsWith("/bulk_delete/")
          : s.url.pathname === "/api/projects/803286/persons/",
    );
  return { sent, fetchFn, of };
}

const queue = (distinctId: string, queuedAt: string, setSentAt: string | null = null) =>
  env.DB.prepare("INSERT INTO pending_analytics_deletions (distinct_id, queued_at, set_sent_at) VALUES (?, ?, ?)")
    .bind(distinctId, queuedAt, setSentAt)
    .run();

const row = (distinctId: string) =>
  env.DB.prepare("SELECT * FROM pending_analytics_deletions WHERE distinct_id = ?")
    .bind(distinctId)
    .first<{ distinct_id: string; queued_at: string; set_sent_at: string | null; attempts: number }>();

const NOW = new Date("2026-12-10T01:00:00Z");

beforeEach(async () => {
  await env.DB.exec("DELETE FROM pending_analytics_deletions");
});

describe("purging a deleted Owner's PostHog data", () => {
  it("sends a new row's id a $set through the capture API, records when, and keeps the row", async () => {
    await queue("id-new", "2026-12-09T10:00:00Z");
    const ph = fakePostHog();

    await runAnalyticsPurge(purgeOn, NOW, ph.fetchFn);

    expect(ph.sent).toHaveLength(1);
    const [capture] = ph.of("capture");
    expect(capture.url.origin).toBe("https://ph.test");
    expect(capture.body).toMatchObject({ api_key: "phc_test_key", event: "$set", distinct_id: "id-new" });
    expect((capture.body as { properties: Record<string, unknown> }).properties.$set).toBeTypeOf("object");
    expect(await row("id-new")).toMatchObject({ set_sent_at: NOW.toISOString(), attempts: 0 });
  });

  it("looks a sent row's person up by distinct_id with the personal key, and keeps the row while it isn't found", async () => {
    await queue("id-waiting", "2026-12-09T10:00:00Z", "2026-12-10T00:50:00Z");
    const ph = fakePostHog();

    await runAnalyticsPurge(purgeOn, NOW, ph.fetchFn);

    expect(ph.sent).toHaveLength(1);
    const [lookup] = ph.of("lookup");
    expect(lookup.method).toBe("GET");
    expect(lookup.url.origin).toBe("https://ph.test");
    expect(lookup.url.searchParams.get("distinct_id")).toBe("id-waiting");
    expect(lookup.headers.get("authorization")).toBe("Bearer phx_test_personal_key");
    expect(await row("id-waiting")).toMatchObject({ set_sent_at: "2026-12-10T00:50:00Z", attempts: 0 });
  });

  it("sends the $set again when the person still isn't found a day after it was sent", async () => {
    await queue("id-lost", "2026-12-08T10:00:00Z", "2026-12-09T00:59:00Z");
    const ph = fakePostHog();

    await runAnalyticsPurge(purgeOn, NOW, ph.fetchFn);

    expect(ph.of("lookup")).toHaveLength(1);
    expect(ph.of("capture").map((c) => c.body)).toMatchObject([{ event: "$set", distinct_id: "id-lost" }]);
    expect(await row("id-lost")).toMatchObject({ set_sent_at: NOW.toISOString() });
  });

  it("bulk deletes a found person by distinct_id, with their events and recordings, and then drops the row", async () => {
    await queue("id-found", "2026-12-09T10:00:00Z", "2026-12-10T00:50:00Z");
    const ph = fakePostHog({ persons: ["id-found"] });

    await runAnalyticsPurge(purgeOn, NOW, ph.fetchFn);

    const [del] = ph.of("delete");
    expect(del.method).toBe("POST");
    expect(del.url.origin).toBe("https://ph.test");
    expect(del.headers.get("authorization")).toBe("Bearer phx_test_personal_key");
    expect(del.body).toEqual({ distinct_ids: ["id-found"], delete_events: true, delete_recordings: true });
    expect(ph.of("capture")).toHaveLength(0);
    expect(await row("id-found")).toBeNull();
  });

  it.each([
    ["the $set", "capture", null],
    ["the lookup", "lookup", "2026-12-10T00:50:00Z"],
    ["the bulk delete", "delete", "2026-12-10T00:50:00Z"],
  ] as const)("keeps the row and counts the attempt when PostHog fails %s", async (_, fail, setSentAt) => {
    await queue("id-failing", "2026-12-09T10:00:00Z", setSentAt);
    await queue("id-next", "2026-12-09T11:00:00Z");
    const ph = fakePostHog({ persons: ["id-failing"], fail });

    await runAnalyticsPurge(purgeOn, NOW, ph.fetchFn);
    await runAnalyticsPurge(purgeOn, NOW, ph.fetchFn);

    expect(await row("id-failing")).toMatchObject({ set_sent_at: setSentAt, attempts: 2 });
    // The next row is still worked on.
    expect(ph.sent.some((s) => (s.body as { distinct_id?: string } | null)?.distinct_id === "id-next" || s.url.searchParams.get("distinct_id") === "id-next")).toBe(true);
  });

  it("keeps the row when the request itself fails", async () => {
    await queue("id-offline", "2026-12-09T10:00:00Z");
    const offline = (async () => {
      throw new TypeError("network down");
    }) as typeof fetch;

    await runAnalyticsPurge(purgeOn, NOW, offline);

    expect(await row("id-offline")).toMatchObject({ set_sent_at: null, attempts: 1 });
  });

  it.each([
    ["no personal API key", { ...purgeOn, POSTHOG_PERSONAL_API_KEY: "" }],
    ["no project id", { ...purgeOn, POSTHOG_PROJECT_ID: "" }],
    ["no project token", { ...purgeOn, POSTHOG_KEY: "" }],
  ])("sends nothing and keeps every row with %s", async (_, bindings) => {
    await queue("id-unsent", "2026-12-09T10:00:00Z");
    await queue("id-sent", "2026-12-09T11:00:00Z", "2026-12-10T00:50:00Z");
    const ph = fakePostHog({ persons: ["id-sent"] });

    await runAnalyticsPurge(bindings, NOW, ph.fetchFn);

    expect(ph.sent).toHaveLength(0);
    expect(await row("id-unsent")).toMatchObject({ set_sent_at: null, attempts: 0 });
    expect(await row("id-sent")).toMatchObject({ set_sent_at: "2026-12-10T00:50:00Z", attempts: 0 });
  });

  it("takes at most its batch size in one run, oldest first", async () => {
    for (let i = 1; i <= 7; i++) await queue(`id-${i}`, `2026-12-09T0${i}:00:00Z`);
    const ph = fakePostHog();

    await runAnalyticsPurge(purgeOn, NOW, ph.fetchFn, 3);

    expect(ph.of("capture").map((c) => (c.body as { distinct_id: string }).distinct_id)).toEqual(["id-1", "id-2", "id-3"]);
    expect((await row("id-4"))?.set_sent_at).toBeNull();
  });
});

describe("the cron run", () => {
  /** An owner with one device, whose road tax expires three days after `day`. */
  async function ownerToRemind(day: string) {
    const user = await makeUser();
    const expiry = new Date(new Date(`${day}T00:00:00Z`).getTime() + 3 * 86400000).toISOString().slice(0, 10);
    await createVehicle(env.DB, user, {
      type: "car",
      name: "Myvi",
      plate: "",
      make: "",
      model: "",
      year: null,
      roadtax_expiry: expiry,
      insurance_expiry: null,
      insurer: "",
    });
    await turnOnReminders(env.DB, user, "2030-01-01");
    return addDevice(user);
  }

  it("runs the purge alongside Reminders", async () => {
    const device = await ownerToRemind("2030-03-01");
    await queue("id-cron", "2030-02-28T10:00:00Z");
    const push = pushService();
    const ph = fakePostHog();

    await runScheduled(purgeOn, new Date("2030-03-01T01:00:00Z"), { pushFetch: push.fetchFn, analyticsFetch: ph.fetchFn });

    expect(push.pushes.map((p) => p.endpoint)).toContain(device.endpoint);
    expect(ph.of("capture").map((c) => (c.body as { distinct_id: string }).distinct_id)).toEqual(["id-cron"]);
  });

  it.each([
    ["PostHog is down", (async () => new Response("down", { status: 503 })) as typeof fetch],
    ["the request throws", (async () => {
      throw new TypeError("network down");
    }) as typeof fetch],
  ])("still sends Reminders when %s", async (_, analyticsFetch) => {
    const device = await ownerToRemind("2030-04-01");
    await queue("id-cron-down", "2030-03-31T10:00:00Z");
    const push = pushService();

    await runScheduled(purgeOn, new Date("2030-04-01T01:00:00Z"), { pushFetch: push.fetchFn, analyticsFetch });

    expect(push.pushes.map((p) => p.endpoint)).toContain(device.endpoint);
    expect(await row("id-cron-down")).toMatchObject({ attempts: 1 });
  });
});
