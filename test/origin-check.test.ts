import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/index";
import { getSessionVersion } from "../src/users";
import { makeUser, sessionHeaders } from "./helpers";
import { newDevice } from "./push";

const app = createApp();
const FOREIGN = "https://evil.simpanresit.com";

/** The user's session cookie alone, so each test says which origin headers go with it. */
const cookieOf = async (userId: number) => ({ cookie: (await sessionHeaders(userId, { deployed: true })).cookie! });

const accountExists = async (userId: number) => (await getSessionVersion(env.DB, userId)) !== null;

const deleteAccount = async (userId: number, headers: Record<string, string>) =>
  app.request(
    "https://lejar.example/account/delete",
    { method: "POST", headers: { ...(await cookieOf(userId)), ...headers }, body: new URLSearchParams({ confirm: "delete" }) },
    env,
  );

describe("origin check", () => {
  it("refuses a signed-in POST from another origin, and changes nothing", async () => {
    const user = await makeUser();
    expect((await deleteAccount(user, { origin: FOREIGN })).status).toBe(403);
    expect(await accountExists(user)).toBe(true);
  });

  it("refuses a sign-out from another origin, and leaves the cookie alone", async () => {
    const headers = { ...(await cookieOf(await makeUser())), origin: FOREIGN };
    const res = await app.request("https://lejar.example/logout", { method: "POST", headers }, env);
    expect(res.status).toBe(403);
    expect(res.headers.getSetCookie()).toEqual([]);
  });

  it.each(["text/plain", "application/json"])("refuses a push subscription sent as %s from another origin", async (type) => {
    const user = await makeUser();
    const d = await newDevice();
    const res = await app.request(
      "https://lejar.example/reminders/devices",
      {
        method: "POST",
        headers: { ...(await cookieOf(user)), origin: FOREIGN, "content-type": type },
        body: JSON.stringify({ endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } }),
      },
      env,
    );
    expect(res.status).toBe(403);
    const { n } = (await env.DB.prepare("SELECT COUNT(*) AS n FROM reminder_devices WHERE user_id = ?")
      .bind(user)
      .first<{ n: number }>())!;
    expect(n).toBe(0);
  });

  it("lets through a POST from Lejar's own origin", async () => {
    const user = await makeUser();
    expect((await deleteAccount(user, { origin: "https://lejar.example" })).status).toBe(200);
    expect(await accountExists(user)).toBe(false);
  });

  it("without an Origin, goes by Sec-Fetch-Site", async () => {
    const user = await makeUser();
    expect((await deleteAccount(user, {})).status).toBe(403);
    expect((await deleteAccount(user, { "sec-fetch-site": "same-site" })).status).toBe(403);
    expect(await accountExists(user)).toBe(true);
    expect((await deleteAccount(user, { "sec-fetch-site": "same-origin" })).status).toBe(200);
  });

  it("refuses an opaque or foreign Origin whatever Sec-Fetch-Site says", async () => {
    const user = await makeUser();
    for (const origin of ["null", FOREIGN]) {
      expect((await deleteAccount(user, { origin, "sec-fetch-site": "same-origin" })).status).toBe(403);
    }
    expect(await accountExists(user)).toBe(true);
  });

  it("lets a local dev server's own pages POST, but no other local port", async () => {
    const logout = async (origin: string) =>
      (await app.request("http://localhost:8787/logout", { method: "POST", headers: { origin } }, env)).status;
    expect(await logout("http://localhost:8787")).toBe(302);
    expect(await logout("http://localhost:3000")).toBe(403);
  });

  it("only matches a request's own address on a local host", async () => {
    const init = { method: "POST", headers: { origin: "https://other.example" } };
    expect((await app.request("https://other.example/logout", init, env)).status).toBe(403);
  });

  it("leaves page visits from elsewhere alone", async () => {
    const headers = { ...(await cookieOf(await makeUser())), origin: FOREIGN, "sec-fetch-site": "cross-site" };
    expect((await app.request("https://lejar.example/", { headers }, env)).status).toBe(200);
  });
});
