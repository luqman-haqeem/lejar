import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/index";
import { countReminderDevices } from "../src/reminder-devices";
import { getUserEmail } from "../src/users";
import { formPostInit, makeUser, postForm, sessionHeaders } from "./helpers";

// Every POST that doesn't take a photo is limited to 64 KiB, checked before its body is read.

const app = createApp({ now: () => new Date("2026-11-18T02:00:00Z") });

/** POSTs `body` as the user with that Content-Length: the real one by default, none for null. */
async function send(path: string, userId: number, body: string, type: string, length: string | null = String(body.length)) {
  const headers: Record<string, string> = { ...(await sessionHeaders(userId)), "content-type": type };
  if (length !== null) headers["content-length"] = length;
  return app.request(path, { method: "POST", headers, body }, env);
}

const FORM = "application/x-www-form-urlencoded";

/** A push subscription a browser could send, padded to `bytes` of JSON. */
function subscription(bytes: number) {
  const b64 = (n: number, first: number) =>
    btoa(String.fromCharCode(first, ...new Array(n - 1).fill(1))).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
  const sub = { endpoint: "https://fcm.googleapis.com/fcm/send/abc", keys: { p256dh: b64(65, 4), auth: b64(16, 1) }, pad: "" };
  return JSON.stringify({ ...sub, pad: "x".repeat(bytes - JSON.stringify(sub).length) });
}

describe("a POST that takes no photo", () => {
  it("is refused with 413 when it's over 64 KiB, and does nothing", async () => {
    const user = await makeUser();
    expect((await send("/reminders/devices", user, subscription(100 * 1024), "application/json")).status).toBe(413);
    expect((await send("/reminders/devices", user, subscription(64 * 1024 + 1), "application/json")).status).toBe(413);
    expect(await countReminderDevices(env.DB, user)).toBe(0);

    expect((await send("/reminders/devices", user, subscription(64 * 1024), "application/json")).status).toBe(204);
    expect(await countReminderDevices(env.DB, user)).toBe(1);
  });

  it.each([null, "", "lots", "-1", "1.5"])("is refused with 411 when it doesn't say how big it is (Content-Length: %s)", async (length) => {
    const user = await makeUser("still-here@example.com");
    expect((await send("/account/delete", user, "confirm=delete", FORM, length)).status).toBe(411);
    expect(await getUserEmail(env.DB, user)).toBe("still-here@example.com");
  });

  it("is checked on every such route, signed in or not", async () => {
    const user = await makeUser();
    const big = `x=${"x".repeat(100 * 1024)}`;
    const paths = ["/account/delete", "/categories/1", "/reminders/test", "/vehicles/1/readings", "/vehicles/1/oil", "/services/1/delete", "/logout"];
    for (const path of paths) expect([path, (await send(path, user, big, FORM)).status]).toEqual([path, 413]);
    const init = formPostInit({ origin: env.APP_ORIGIN }, { x: big });
    expect((await app.request("/auth/dev", init, env)).status).toBe(413);
  });

  it("needs no Content-Length when it has no body", async () => {
    const res = await app.request("/logout", { method: "POST", headers: await sessionHeaders(await makeUser()) }, env);
    expect(res.status).toBe(302);
  });
});

describe("a form that can take a photo", () => {
  it("keeps its own, higher limit", async () => {
    const user = await makeUser();
    const added = await postForm(app, "/vehicles", user, { type: "car", name: "Myvi", pad: "x".repeat(100 * 1024) });
    expect(added.status).toBe(302);
    const car = added.headers.get("location")!.match(/^\/vehicles\/(\d+)/)![1];
    const big = { pad: "x".repeat(100 * 1024) };
    const visit = { date: "2026-03-14", odometer_km: "52000", total: "150" };
    expect((await postForm(app, `/vehicles/${car}`, user, { name: "Myvi", ...big })).status).toBe(302);
    const saved = await postForm(app, "/services", user, { vehicle_id: car, ...visit, ...big });
    const service = saved.headers.get("location")!.match(/stamped=(\d+)$/)![1];
    expect((await postForm(app, `/services/${service}`, user, { ...visit, ...big })).status).toBe(302);
    // No photo chosen, so /scan asks for one: it read the form.
    expect((await postForm(app, "/scan", user, { vehicle: car, ...big })).status).toBe(400);
  });
});
