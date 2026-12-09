import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/index";
import { signInUser } from "../src/users";
import { makeUser, sessionHeaders } from "./helpers";

const app = createApp();

async function deleteUserRow(userId: number) {
  await env.DB.prepare("DELETE FROM users WHERE id = ?").bind(userId).run();
}

/** Session headers for an Owner whose user row was then deleted directly. */
async function deletedOwnerHeaders() {
  const userId = await makeUser();
  const headers = await sessionHeaders(userId);
  await deleteUserRow(userId);
  return { userId, headers };
}

function expectSentToLoginWithCookieCleared(res: Response) {
  expect(res.status).toBe(302);
  expect(res.headers.get("location")).toBe("/login");
  const cleared = res.headers.get("set-cookie") ?? "";
  expect(cleared).toMatch(/^lejar_session=;/);
  expect(cleared).toContain("Max-Age=0");
  expect(cleared).toContain("Path=/");
}

describe("a session needs a living Owner", () => {
  it("clears a deleted Owner's cookie and sends a page visit to sign-in", async () => {
    const { headers } = await deletedOwnerHeaders();
    expectSentToLoginWithCookieCleared(await app.request("/", { headers }, env));
  });

  it("clears a deleted Owner's cookie and sends a save to sign-in", async () => {
    const { userId, headers } = await deletedOwnerHeaders();
    const res = await app.request(
      "/vehicles",
      { method: "POST", headers, body: new URLSearchParams({ type: "car", name: "Myvi" }) },
      env,
    );
    expectSentToLoginWithCookieCleared(res);
    const { n } = (await env.DB.prepare("SELECT COUNT(*) AS n FROM vehicles WHERE user_id = ?")
      .bind(userId)
      .first<{ n: number }>())!;
    expect(n).toBe(0);
  });

  it("still lets a living Owner in", async () => {
    const userId = await makeUser();
    const res = await app.request("/", { headers: await sessionHeaders(userId) }, env);
    expect(res.status).toBe(200);
  });
});

describe("account ids are never reused", () => {
  it("gives the next sign-up a higher id than a deleted newest Owner's", async () => {
    const newest = await makeUser("newest@example.com");
    await deleteUserRow(newest);

    const next = await signInUser(env.DB, `sub-${crypto.randomUUID()}`, "next@example.com");
    expect(next.created).toBe(true);
    expect(next.id).toBeGreaterThan(newest);
  });
});
