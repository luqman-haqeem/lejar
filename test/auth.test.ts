import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/index";
import { b64url } from "../src/encoding";
import { hmac, verifySession } from "../src/session";
import { cookieValue, fakeGoogle, signInThroughGoogle } from "./fake-google";
import { makeUser, sessionHeaders } from "./helpers";

const app = createApp();

describe("route guard and sign-in page", () => {
  it("redirects a signed-out visitor from an app page to sign-in", async () => {
    const res = await app.request("/vehicles/1", {}, env);
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/login");
  });

  it("redirects a forged session cookie to sign-in", async () => {
    const res = await app.request("/profile", { headers: { cookie: "lejar_session=forged.cookie" } }, env);
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/login");
  });

  it("serves the health check without signing in", async () => {
    const res = await app.request("/healthz", {}, env);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("ok");
  });

  it("shows a Sign in with Google button", async () => {
    const res = await app.request("/login", {}, env);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("Sign in with Google");
    expect(html).toContain('href="/auth/google"');
  });
});

describe("starting Google sign-in", () => {
  it("redirects to Google with PKCE, state and only the openid email scopes", async () => {
    const res = await app.request("https://kereta.test/auth/google", {}, env);
    expect(res.status).toBe(302);

    const url = new URL(res.headers.get("location")!);
    expect(`${url.origin}${url.pathname}`).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(url.searchParams.get("client_id")).toBe("test-client-id");
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("scope")).toBe("openid email");
    expect(url.searchParams.get("redirect_uri")).toBe("https://kereta.test/auth/google/callback");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("code_challenge")).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(url.searchParams.get("state")).toMatch(/^[A-Za-z0-9_-]{20,}$/);

    const setCookie = res.headers.get("set-cookie")!;
    expect(setCookie).toMatch(/^__Host-lejar_oauth=/);
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("Max-Age=600");
    expect(setCookie).toMatch(/; Path=\/(;|$)/);
    expect(setCookie).toContain("Secure");
    expect(setCookie).not.toContain("Domain");
  });

  it("uses a fresh state each time", async () => {
    const a = new URL((await app.request("/auth/google", {}, env)).headers.get("location")!);
    const b = new URL((await app.request("/auth/google", {}, env)).headers.get("location")!);
    expect(a.searchParams.get("state")).not.toBe(b.searchParams.get("state"));
  });
});

describe("returning from Google", () => {
  it("signs in a verified account, creating its user, and opens the dashboard", async () => {
    const app = createApp({
      fetchFn: fakeGoogle({ sub: "sub-new", email: "new@example.com", email_verified: true }),
    });
    const res = await signInThroughGoogle(app);

    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/");
    const sessionHeader = res.headers.getSetCookie().find((c) => c.startsWith("__Host-lejar_session="))!;
    expect(sessionHeader).toContain("HttpOnly");
    expect(sessionHeader).toContain("Secure");
    expect(sessionHeader).toContain("SameSite=Lax");
    expect(sessionHeader).toMatch(/; Path=\/(;|$)/);
    expect(sessionHeader).not.toContain("Domain");
    expect(sessionHeader).toContain(`Max-Age=${30 * 24 * 60 * 60}`);

    const dashboard = await app.request(
      "https://kereta.test/",
      { headers: { cookie: `__Host-lejar_session=${cookieValue(res, "__Host-lejar_session")}` } },
      env,
    );
    expect(dashboard.status).toBe(200);
  });

  it("reuses the same user for the same Google account and refreshes its email", async () => {
    const first = await signInThroughGoogle(
      createApp({ fetchFn: fakeGoogle({ sub: "sub-repeat", email: "old@example.com", email_verified: true }) }),
    );
    const second = await signInThroughGoogle(
      createApp({ fetchFn: fakeGoogle({ sub: "sub-repeat", email: "new@example.com", email_verified: true }) }),
    );
    const other = await signInThroughGoogle(
      createApp({ fetchFn: fakeGoogle({ sub: "sub-someone-else", email: "x@example.com", email_verified: true }) }),
    );

    const id1 = (await verifySession(cookieValue(first, "__Host-lejar_session"), env.SESSION_SECRET))?.userId;
    const id2 = (await verifySession(cookieValue(second, "__Host-lejar_session"), env.SESSION_SECRET))?.userId;
    const id3 = (await verifySession(cookieValue(other, "__Host-lejar_session"), env.SESSION_SECRET))?.userId;
    expect(id1).toBeDefined();
    expect(id2).toBe(id1);
    expect(id3).not.toBe(id1);

    const row = await env.DB.prepare("SELECT email FROM users WHERE google_sub = ?").bind("sub-repeat").first();
    expect(row?.email).toBe("new@example.com");
  });
});

describe("refusing to sign in", () => {
  const verified = { sub: "sub-refused", email: "r@example.com", email_verified: true };

  it("rejects an unverified Google email without creating a user or session", async () => {
    const app = createApp({ fetchFn: fakeGoogle({ sub: "sub-unverified", email: "u@example.com", email_verified: false }) });
    const res = await signInThroughGoogle(app);

    expect(res.status).toBe(403);
    expect(await res.text()).toContain("Not authorised");
    expect(cookieValue(res, "__Host-lejar_session")).toBeUndefined();
    const row = await env.DB.prepare("SELECT id FROM users WHERE google_sub = ?").bind("sub-unverified").first();
    expect(row).toBeNull();
  });

  it("rejects a state that does not match the one we issued", async () => {
    const res = await signInThroughGoogle(createApp({ fetchFn: fakeGoogle(verified) }), { state: "attacker-state" });
    expect(res.status).toBe(400);
    expect(cookieValue(res, "__Host-lejar_session")).toBeUndefined();
  });

  it("rejects a callback that arrives without our sign-in cookie", async () => {
    const res = await signInThroughGoogle(createApp({ fetchFn: fakeGoogle(verified) }), { withOauthCookie: false });
    expect(res.status).toBe(400);
    expect(cookieValue(res, "__Host-lejar_session")).toBeUndefined();
  });

  it("shows sign-in again with an error when Google refuses the code", async () => {
    const res = await signInThroughGoogle(createApp({ fetchFn: fakeGoogle(verified) }), { code: "expired-code" });
    expect(res.status).toBe(400);
    expect(await res.text()).toContain("Sign in with Google");
    expect(cookieValue(res, "__Host-lejar_session")).toBeUndefined();
  });
});

describe("edge cases on the way back from Google", () => {
  it("says sign-in was cancelled when the user declines on Google's screen", async () => {
    const res = await app.request("https://kereta.test/auth/google/callback?error=access_denied&state=x", {}, env);
    expect(res.status).toBe(400);
    expect(await res.text()).toContain("Sign-in was cancelled");
  });

  it("keeps the session cookie Secure over https but not on plain-http local dev", async () => {
    const user = { sub: "sub-local", email: "l@example.com", email_verified: true };
    const https = await signInThroughGoogle(createApp({ fetchFn: fakeGoogle(user) }));
    const httpApp = createApp({ fetchFn: fakeGoogle(user) });
    const start = await httpApp.request("http://localhost:8787/auth/google", {}, env);
    const state = new URL(start.headers.get("location")!).searchParams.get("state")!;
    const local = await httpApp.request(
      `http://localhost:8787/auth/google/callback?code=good-code&state=${state}`,
      { headers: { cookie: start.headers.get("set-cookie")!.split(";")[0] } },
      env,
    );

    const sessionCookie = (res: Response) => res.headers.getSetCookie().find((c) => c.includes("lejar_session="))!;
    expect(local.status).toBe(302);
    expect(sessionCookie(https)).toContain("Secure");
    expect(sessionCookie(local)).toMatch(/^lejar_session=/);
    expect(sessionCookie(local)).not.toContain("Secure");
  });
});

describe("signing out", () => {
  const account = (sub: string) => createApp({ fetchFn: fakeGoogle({ sub, email: `${sub}@example.com`, email_verified: true }) });
  /** Signs in through Google and returns the headers that browser would send from then on. */
  const signIn = async (app: ReturnType<typeof createApp>) => ({
    cookie: `__Host-lejar_session=${cookieValue(await signInThroughGoogle(app), "__Host-lejar_session")}`,
  });
  const profile = (headers: Record<string, string>) => app.request("https://kereta.test/profile", { headers }, env);
  const signOut = (headers: Record<string, string>) => app.request("https://kereta.test/logout", { method: "POST", headers: { ...headers, origin: env.APP_ORIGIN } }, env);

  it("ends the session itself, so a kept copy of its cookie no longer works", async () => {
    const headers = await signIn(account("sub-signs-out"));
    expect((await profile(headers)).status).toBe(200);

    await signOut(headers);

    const res = await profile(headers);
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/login");
  });

  it("ends the Owner's sessions on every device, and no one else's", async () => {
    const mine = account("sub-two-devices");
    const phone = await signIn(mine);
    const laptop = await signIn(mine);
    const other = await signIn(account("sub-bystander"));

    await signOut(phone);

    expect((await profile(laptop)).status).toBe(302);
    expect((await profile(other)).status).toBe(200);
  });

  it("lets the Owner sign in again, and an ended session can't sign them out of the new one", async () => {
    const app = account("sub-back-again");
    const old = await signIn(app);
    await signOut(old);
    const current = await signIn(app);

    await signOut(old);

    expect((await profile(current)).status).toBe(200);
  });

  it("honours a cookie from before sessions had versions until its Owner signs out", async () => {
    const payload = b64url(`${await makeUser()}|${Date.now() + 60_000}`);
    const headers = { cookie: `__Host-lejar_session=${payload}.${b64url(await hmac(env.SESSION_SECRET, payload))}` };
    expect((await profile(headers)).status).toBe(200);

    await signOut(headers);

    expect((await profile(headers)).status).toBe(302);
  });
});

describe("a session cookie without the __Host- prefix, which any host under the same domain could have set", () => {
  const plain = async () => (await sessionHeaders(await makeUser())).cookie!;

  // Over http too: a deployed host answers there, and must not honour the name local dev uses.
  it.each(["https://lejar.example", "http://lejar.example"])("is not a sign-in on %s, and is cleared", async (origin) => {
    const res = await app.request(`${origin}/profile`, { headers: { cookie: await plain() } }, env);
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/login");
    const cleared = res.headers.getSetCookie().find((c) => c.startsWith("lejar_session="))!;
    expect(cleared).toContain("Max-Age=0");
  });

  it("is not a sign-in even with the signed value of a real one", async () => {
    const google = fakeGoogle({ sub: "sub-old-name", email: "old-name@example.com", email_verified: true });
    const value = cookieValue(await signInThroughGoogle(createApp({ fetchFn: google })), "__Host-lejar_session");
    const profile = (name: string) =>
      app.request("https://kereta.test/profile", { headers: { cookie: `${name}=${value}` } }, env);
    expect((await profile("__Host-lejar_session")).status).toBe(200);

    const res = await profile("lejar_session");
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/login");
    expect(res.headers.getSetCookie().find((c) => c.startsWith("lejar_session="))).toContain("Max-Age=0");
  });

  it("doesn't get in the way of the real one", async () => {
    const real = (await sessionHeaders(await makeUser("real@example.com"), { deployed: true })).cookie!;
    for (const cookie of [`${await plain()}; ${real}`, `${real}; ${await plain()}`]) {
      const res = await app.request("https://lejar.example/profile", { headers: { cookie } }, env);
      expect(res.status).toBe(200);
      expect(await res.text()).toContain("Signed in as real@example.com");
    }
  });
});
