import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { scansLeft, takeScan } from "../src/db";
import { createApp } from "../src/index";
import { runScheduled } from "../src/scheduled";
import { signInUser } from "../src/users";
import { makeUser, postForm, seedPhotoUploads, seedServices, sessionHeaders } from "./helpers";

// Each test uses its own far-future day so the all-users total isn't shared between tests.
let day = 0;
const freshDay = () => `2031-01-${String(++day).padStart(2, "0")}`;

/** Stands for one Google account: the caps only need a key that is its own. */
const newAccount = () => `account-${crypto.randomUUID()}`;

describe("counting scans", () => {
  it("allows 20 scans per user per day, then refuses", async () => {
    const account = newAccount();
    const today = freshDay();
    for (let i = 0; i < 20; i++) expect(await takeScan(env.DB, account, today, 20, 300)).toBe(true);
    expect(await takeScan(env.DB, account, today, 20, 300)).toBe(false);
    expect(await scansLeft(env.DB, account, today, 20, 300)).toBe(0);
  });

  it("resets the next day and doesn't limit other users", async () => {
    const account = newAccount();
    const today = freshDay();
    for (let i = 0; i < 3; i++) await takeScan(env.DB, account, today, 3, 300);
    expect(await takeScan(env.DB, account, today, 3, 300)).toBe(false);
    expect(await takeScan(env.DB, account, freshDay(), 3, 300)).toBe(true);
    expect(await takeScan(env.DB, newAccount(), today, 3, 300)).toBe(true);
  });

  it("stops everyone once the overall daily limit is reached", async () => {
    const [a, b, c] = [newAccount(), newAccount(), newAccount()];
    const today = freshDay();
    expect(await takeScan(env.DB, a, today, 20, 2)).toBe(true);
    expect(await takeScan(env.DB, b, today, 20, 2)).toBe(true);
    expect(await takeScan(env.DB, c, today, 20, 2)).toBe(false);
    expect(await takeScan(env.DB, a, today, 20, 2)).toBe(false);
    expect(await scansLeft(env.DB, c, today, 20, 2)).toBe(0);
  });

  it("can't be overrun by scans fired at the same moment", async () => {
    const account = newAccount();
    const today = freshDay();
    const results = await Promise.all(Array.from({ length: 30 }, () => takeScan(env.DB, account, today, 20, 300)));
    expect(results.filter(Boolean)).toHaveLength(20);
    expect(await scansLeft(env.DB, account, today, 20, 300)).toBe(0);
  });

  it("reports how many are left", async () => {
    const account = newAccount();
    const today = freshDay();
    expect(await scansLeft(env.DB, account, today, 20, 300)).toBe(20);
    await takeScan(env.DB, account, today, 20, 300);
    expect(await scansLeft(env.DB, account, today, 20, 300)).toBe(19);
    expect(await scansLeft(env.DB, account, today, 20, 1)).toBe(0);
  });
});

describe("the daily cron run", () => {
  it("deletes the counts from before today in Kuala Lumpur, and keeps today's", async () => {
    const account = newAccount();
    for (const date of ["2031-03-08", "2031-03-09", "2031-03-10"]) await takeScan(env.DB, account, date, 20, 300);
    // 01:00 on 10/03/2031 in Kuala Lumpur, still the 9th in UTC.
    await runScheduled(env, new Date("2031-03-09T17:00:00Z"));
    const { results } = await env.DB.prepare("SELECT date FROM scan_quota WHERE account_key = ?").bind(account).all();
    expect(results).toEqual([{ date: "2031-03-10" }]);
  });

  it("does the same with the counts of photo uploads", async () => {
    const user = await makeUser();
    for (const date of ["2031-03-08", "2031-03-09", "2031-03-10"]) await seedPhotoUploads(user, date, 1);
    await runScheduled(env, new Date("2031-03-09T17:00:00Z"));
    const { results } = await env.DB.prepare("SELECT date FROM photo_uploads WHERE user_id = ?").bind(user).all();
    expect(results).toEqual([{ date: "2031-03-10" }]);
  });
});

describe("the scan limit in the app", () => {
  // 03/02/2031 in Kuala Lumpur, a day no other test scans on. Per-user cap 2 (set below).
  const now = () => new Date("2031-02-03T02:00:00Z");
  const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
  const reply = JSON.stringify({ date: "2031-02-01", odometer_km: "1000", workshop: "", total: "10", lines: [] });

  function setup(clock = now) {
    const calls: Request[] = [];
    const aiFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push(new Request(input, init));
      return Response.json({ choices: [{ message: { content: reply } }] });
    }) as typeof fetch;
    const app = createApp({ now: clock, aiFetch });
    const capped = { ...env, SCAN_CAP_PER_USER: "2", SCAN_CAP_GLOBAL: "300" };
    return { app, calls, capped };
  }

  async function addCar(app: ReturnType<typeof createApp>, capped: Cloudflare.Env, userId: number) {
    const res = await postForm(app, "/vehicles", userId, { type: "car", name: "Myvi" }, capped);
    return Number(res.headers.get("location")!.match(/^\/vehicles\/(\d+)\?added=1$/)![1]);
  }

  async function scan(app: ReturnType<typeof createApp>, capped: Cloudflare.Env, userId: number, car: number, file: File) {
    const form = new FormData();
    form.append("vehicle", String(car));
    form.append("photo", file);
    const encoded = new Request("https://kereta.test", { method: "POST", body: form });
    const body = await encoded.arrayBuffer();
    const headers = {
      ...(await sessionHeaders(userId)),
      "content-type": encoded.headers.get("content-type")!,
      "content-length": String(body.byteLength),
    };
    return app.request("/scan", { method: "POST", headers, body }, capped);
  }

  const stored = async (userId: number) => (await env.RECEIPTS.list({ prefix: `receipts/${userId}/` })).objects.length;
  const scanPage = async (app: ReturnType<typeof createApp>, capped: Cloudflare.Env, userId: number) =>
    (await app.request("/scan", { headers: await sessionHeaders(userId) }, capped)).text();

  it("shows scans left, then points to manual entry with 429 once they're used up", async () => {
    const { app, calls, capped } = setup();
    const user = await makeUser();
    const car = await addCar(app, capped, user);
    const photo = () => new File([JPEG], "r.jpg", { type: "image/jpeg" });

    expect(await scanPage(app, capped, user)).toContain("2 scans left today");
    expect((await scan(app, capped, user, car, photo())).status).toBe(200);
    expect(await scanPage(app, capped, user)).toContain("1 scan left today");
    expect((await scan(app, capped, user, car, photo())).status).toBe(200);

    const over = await scan(app, capped, user, car, photo());
    expect(over.status).toBe(429);
    const html = await over.text();
    expect(html).toContain("Daily scan limit reached — you can still log manually");
    expect(html).toContain(`href="/services/new?vehicle=${car}"`);
    expect(calls).toHaveLength(2);
    expect(await stored(user)).toBe(2);

    const page = await scanPage(app, capped, user);
    expect(page).toContain("Daily scan limit reached — you can still log manually");
    expect(page).not.toContain('name="photo"');
  });

  it("doesn't read a receipt, or count a scan, when there's no room for another Service", async () => {
    const { app, calls, capped } = setup();
    const user = await makeUser();
    const car = await addCar(app, capped, user);
    await seedServices(car, 30, new Date().toISOString());
    const res = await scan(app, capped, user, car, new File([JPEG], "r.jpg", { type: "image/jpeg" }));
    expect(res.status).toBe(400);
    const html = await res.text();
    expect(html).toContain("You can record at most 30 services a day. Try again tomorrow.");
    expect(html).toContain("2 scans left today");
    expect(calls).toHaveLength(0);
    expect(await stored(user)).toBe(0);
  });

  it("doesn't count uploads rejected for size or type", async () => {
    const { app, calls, capped } = setup();
    const user = await makeUser();
    const car = await addCar(app, capped, user);
    const pdf = new File([new Uint8Array([1])], "r.pdf", { type: "application/pdf" });
    const big = new File([new Uint8Array(2 * 1024 * 1024 + 1)], "r.jpg", { type: "image/jpeg" });
    expect((await scan(app, capped, user, car, pdf)).status).toBe(415);
    expect((await scan(app, capped, user, car, big)).status).toBe(413);
    expect(await scanPage(app, capped, user)).toContain("2 scans left today");
    expect(calls).toHaveLength(0);
  });

  it("gives the scan back, and says so, when the photo can't be stored", async () => {
    const broken = {
      ...env,
      SCAN_CAP_PER_USER: "1",
      SCAN_CAP_GLOBAL: "300",
      RECEIPTS: { ...env.RECEIPTS, put: async () => { throw new Error("R2 down"); } } as unknown as R2Bucket,
    };
    const app = createApp({ now, aiFetch: (async () => { throw new Error("not called"); }) as typeof fetch });
    const user = await makeUser();
    const car = await addCar(app, broken, user);
    const res = await scan(app, broken, user, car, new File([JPEG], "r.jpg", { type: "image/jpeg" }));
    expect(res.status).toBe(503);
    expect(await res.text()).toContain("Couldn&#39;t store the photo just now");
    expect(await scanPage(app, broken, user)).toContain("1 scan left today");
  });

  it("still says what was wrong with an upload when no scans are left", async () => {
    const { app, capped } = setup();
    const user = await makeUser();
    const car = await addCar(app, capped, user);
    const jpeg = () => new File([JPEG], "r.jpg", { type: "image/jpeg" });
    await scan(app, capped, user, car, jpeg());
    await scan(app, capped, user, car, jpeg());
    const pdf = await scan(app, capped, user, car, new File([new Uint8Array([1])], "r.pdf", { type: "application/pdf" }));
    expect(pdf.status).toBe(415);
    expect(await pdf.text()).toContain("Unsupported image");
  });

  it("counts a scan even when the AI fails", async () => {
    const capped = { ...env, SCAN_CAP_PER_USER: "2", SCAN_CAP_GLOBAL: "300" };
    const failing = (async () => new Response("down", { status: 502 })) as typeof fetch;
    const app = createApp({ now, aiFetch: failing });
    const user = await makeUser();
    const car = await addCar(app, capped, user);
    expect((await scan(app, capped, user, car, new File([JPEG], "r.jpg", { type: "image/jpeg" }))).status).toBe(200);
    expect(await scanPage(app, capped, user)).toContain("1 scan left today");
  });

  describe("after an Account deletion", () => {
    const jpeg = () => new File([JPEG], "r.jpg", { type: "image/jpeg" });
    const deleteAccount = async (app: ReturnType<typeof createApp>, capped: Cloudflare.Env, userId: number) => {
      const res = await postForm(app, "/account/delete", userId, { confirm: "delete" }, capped);
      expect(res.status).toBe(200);
    };

    it("still refuses the same Google account once its scans for the day are used up", async () => {
      const { app, calls, capped } = setup(() => new Date("2031-02-04T02:00:00Z"));
      const sub = `sub-${crypto.randomUUID()}`;
      const first = (await signInUser(env.DB, sub, "back@example.com")).id;
      const car = await addCar(app, capped, first);
      for (let i = 0; i < 2; i++) expect((await scan(app, capped, first, car, jpeg())).status).toBe(200);
      await deleteAccount(app, capped, first);

      const again = (await signInUser(env.DB, sub, "back@example.com")).id;
      expect(again).not.toBe(first);
      expect((await scan(app, capped, again, await addCar(app, capped, again), jpeg())).status).toBe(429);
      expect(calls).toHaveLength(2);
    });

    it("still counts the deleted Owner's scans toward everyone's limit", async () => {
      const { app, calls, capped } = setup(() => new Date("2031-02-05T02:00:00Z"));
      const oneForAll = { ...capped, SCAN_CAP_GLOBAL: "1" };
      const [leaving, staying] = [await makeUser(), await makeUser()];
      expect((await scan(app, oneForAll, leaving, await addCar(app, oneForAll, leaving), jpeg())).status).toBe(200);
      await deleteAccount(app, oneForAll, leaving);

      expect((await scan(app, oneForAll, staying, await addCar(app, oneForAll, staying), jpeg())).status).toBe(429);
      expect(calls).toHaveLength(1);
    });
  });
});
