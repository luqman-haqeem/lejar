import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/index";
import { CAR_TEMPLATE, MOTORBIKE_TEMPLATE } from "../src/lib/templates";
import { makeUser, sessionHeaders } from "./helpers";

const app = createApp();

describe("the homepage", () => {
  const home = async (headers: HeadersInit = {}) => app.request("/", { headers }, env);

  it("greets a signed-out visitor at / with a way to sign in and a link to Privacy", async () => {
    const res = await home();
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("stamped in your book");
    expect(html).toContain('href="/auth/google"');
    expect(html).toContain('href="/privacy"');
    expect(html).not.toContain('class="tabbar"');
  });

  it("doesn't claim nothing is kept before Save: a scanned photo is, for about a day", async () => {
    expect(await (await home()).text()).not.toContain("Nothing is saved until");
  });

  it("is what a forged session cookie gets at /, never a dashboard", async () => {
    expect(await (await home({ cookie: "lejar_session=forged.cookie" })).text()).toContain("stamped in your book");
  });

  it("shows the schedules new vehicles really start with", async () => {
    const html = await (await home()).text();
    for (const { name } of [...CAR_TEMPLATE, ...MOTORBIKE_TEMPLATE]) expect(html).toContain(name.replace("&", "&amp;"));
    expect(html).toContain("10,000 km or 6 months");
  });

  it("gives way to the dashboard once signed in", async () => {
    const html = await (await home(await sessionHeaders(await makeUser()))).text();
    expect(html).not.toContain("stamped in your book");
    expect(html).toContain('class="tabbar"');
  });
});

describe("the privacy page", () => {
  it("loads without signing in and explains what's stored, OpenRouter, and how to ask for deletion", async () => {
    const res = await app.request("/privacy", {}, env);
    expect(res.status).toBe(200);
    const html = await res.text();
    for (const text of ["Google email", "vehicles", "services", "Receipt photos", "OpenRouter", "never sold or shared"]) {
      expect(html).toContain(text);
    }
    expect(html).toContain("deleted within about a day");
    expect(html).not.toContain("Nothing is saved until");
    expect(env.CONTACT_EMAIL).toMatch(/@/);
    expect(html).toContain(`href="mailto:${env.CONTACT_EMAIL}`);
  });

  it("says the Owner can delete their account and download their data from Profile, with email as the fallback", async () => {
    const html = await (await app.request("/privacy", {}, env)).text();
    const deletion = html.slice(html.indexOf("Deleting your data"), html.indexOf("<h2>Questions"));
    expect(deletion).toContain("Delete my account");
    expect(deletion).toContain("Download my data");
    expect(deletion).toContain("Profile");
    expect(deletion).toContain(`href="mailto:${env.CONTACT_EMAIL}?subject=Lejar%20account%20deletion"`);
    expect(deletion).toContain("PostHog");
    expect(deletion).toContain("within a few days");
  });

  it("is linked from the sign-in page", async () => {
    expect(await (await app.request("/login", {}, env)).text()).toContain('href="/privacy"');
  });
});

describe("adding to the Home Screen", () => {
  it("links the manifest and sets the iOS web-app tags on every page", async () => {
    for (const html of [
      await (await app.request("/login", {}, env)).text(),
      await (await app.request("/", { headers: await sessionHeaders(await makeUser()) }, env)).text(),
    ]) {
      expect(html).toContain('<link rel="manifest" href="/manifest.webmanifest"');
      expect(html).toContain('<link rel="apple-touch-icon" href="/apple-touch-icon.png"');
      expect(html).toContain('<meta name="apple-mobile-web-app-capable" content="yes"');
      expect(html).toContain('<meta name="apple-mobile-web-app-title" content="Lejar"');
      expect(html).toContain('<meta name="theme-color"');
    }
  });

  it("never shows the old name", async () => {
    for (const html of [
      await (await app.request("/login", {}, env)).text(),
      await (await app.request("/privacy", {}, env)).text(),
      await (await app.request("/", { headers: await sessionHeaders(await makeUser()) }, env)).text(),
    ]) {
      expect(html).not.toMatch(/kereta/i);
      expect(html).toContain("Lejar");
    }
  });

  it("treats an old kereta_session cookie as signed out", async () => {
    const res = await app.request("/profile", { headers: { cookie: "kereta_session=anything" } }, env);
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/login");
  });

  it("has a service worker only to show Reminders: it caches nothing and handles no requests", async () => {
    const sw = await (await env.ASSETS.fetch("https://kereta.test/sw.js")).text();
    expect(sw).toContain('addEventListener("push"');
    expect(sw).not.toContain('addEventListener("fetch"');
    expect(sw).not.toContain("caches.");
  });

  it("has a separate maskable icon", async () => {
    const manifest = (await (await env.ASSETS.fetch("https://kereta.test/manifest.webmanifest")).json()) as { icons: { src: string; purpose?: string }[] };
    expect(manifest.icons).toContainEqual(expect.objectContaining({ src: "/icon-512-maskable.png", purpose: "maskable" }));
    expect(manifest.icons.filter((i) => i.purpose?.includes("maskable"))).toHaveLength(1);
  });

  it("picks a light or dark favicon from the colour scheme", async () => {
    const html = await (await app.request("/login", {}, env)).text();
    expect(html).toContain('<link rel="icon" href="/favicon-32.png" type="image/png" media="(prefers-color-scheme: light)"');
    expect(html).toContain('<link rel="icon" href="/favicon-32-dark.png" type="image/png" media="(prefers-color-scheme: dark)"');
  });

  it("serves a standalone manifest with 192 px and 512 px icons", async () => {
    const res = await env.ASSETS.fetch("https://kereta.test/manifest.webmanifest");
    expect(res.status).toBe(200);
    const manifest = (await res.json()) as { name: string; display: string; start_url: string; icons: { src: string; sizes: string }[] };
    expect(manifest).toMatchObject({ name: "Lejar", display: "standalone", start_url: "/" });
    expect(manifest.icons.map((i) => i.sizes)).toEqual(expect.arrayContaining(["192x192", "512x512"]));
    for (const icon of [...manifest.icons.map((i) => i.src), "/apple-touch-icon.png", "/favicon-32.png", "/favicon-32-dark.png"]) {
      const png = await env.ASSETS.fetch(`https://kereta.test${icon}`);
      expect(png.status, icon).toBe(200);
      expect(new Uint8Array(await png.arrayBuffer()).slice(1, 4)).toEqual(new Uint8Array([0x50, 0x4e, 0x47])); // "PNG"
    }
  });
});
