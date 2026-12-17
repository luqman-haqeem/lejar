import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/index";
import { CAR_TEMPLATE, MOTORBIKE_TEMPLATE } from "../src/lib/templates";
import { makeUser, postForm, sessionHeaders } from "./helpers";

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

/** The four legal pages: each with its language, its other language, and its counterpart (Terms or Privacy). */
const LEGAL = [
  { path: "/terms", lang: "en", other: "/ms/terms", counterpart: "/privacy", updated: "Last updated: 18 December 2026" },
  { path: "/ms/terms", lang: "ms", other: "/terms", counterpart: "/ms/privacy", updated: "Kemas kini terakhir: 18 Disember 2026" },
  { path: "/privacy", lang: "en", other: "/ms/privacy", counterpart: "/terms", updated: "Last updated: 18 December 2026" },
  { path: "/ms/privacy", lang: "ms", other: "/privacy", counterpart: "/ms/terms", updated: "Kemas kini terakhir: 18 Disember 2026" },
];

describe("the Terms and Privacy pages", () => {
  const page = async (path: string) => (await app.request(path, {}, env)).text();

  it.each(LEGAL)("$path loads signed out in its language, dated, linked to its other language and counterpart", async (p) => {
    const res = await app.request(p.path, {}, env);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain(`<html lang="${p.lang}">`);
    expect(html).toContain(p.updated);
    expect(html).toContain(`href="${p.counterpart}"`);
    // The language switch is at the top, before the heading.
    expect(html.slice(0, html.indexOf("<h1"))).toContain(`href="${p.other}"`);
    expect(html).toContain(`href="mailto:${env.CONTACT_EMAIL}"`);
    expect(html).toContain("Luqman Haqeem");
  });

  it("numbers the same clauses in both languages", async () => {
    const numbers = (html: string) => [...html.matchAll(/class="clause-no">([\d.]+)</g)].map((m) => m[1]);
    for (const path of ["/terms", "/privacy"]) {
      const english = numbers(await page(path));
      expect(english.slice(0, 2)).toEqual(["1.1", "1.2"]);
      expect(numbers(await page(`/ms${path}`))).toEqual(english);
    }
  });
});

/** The page's text, tags and line breaks gone, so a check reads like the page does. */
const textOf = async (path: string) =>
  (await (await app.request(path, {}, env)).text()).replace(/<[^>]*>/g, "").replace(/\s+/g, " ");

describe("the Terms", () => {
  it.each([
    ["who runs Lejar", "operated by Luqman Haqeem, an individual", "dikendalikan oleh Luqman Haqeem, seorang individu"],
    ["signing in is agreeing", "By signing in to the Service", "Dengan mendaftar masuk ke Perkhidmatan"],
    ["free, with notice before any charge", "notice before introducing any charge", "notis kepada Pengguna sebelum mengenakan apa-apa caj"],
    ["users own their data", "All rights in your User Data remain yours", "Segala hak dalam Data Pengguna anda kekal milik anda"],
    ["data used only to run the service", "solely for the purpose of operating the Service", "semata-mata bagi tujuan mengendalikan Perkhidmatan"],
    ["scans can be wrong", "may misread", "mungkin tersalah baca"],
    ["check before saving", "check every detail", "menyemak setiap butiran"],
    ["due dates are estimates", "are estimates derived", "ialah anggaran"],
    ["intervals are general", "are general figures", "ialah angka umum"],
    ["manual and workshop first", "the advice of your workshop shall take precedence", "nasihat bengkel anda hendaklah diutamakan"],
    ["Reminders can fail", "may be delayed or may fail", "mungkin lewat atau gagal dihantar"],
    ["renewing is the user's job", "renewing your road tax and insurance on time", "memperbaharui cukai jalan dan insurans anda tepat pada masanya"],
    ["histories aren't verified", "does not verify those records", "tidak mengesahkan rekod tersebut"],
    ["no false records", "any false record", "apa-apa rekod palsu"],
    ["no attacks", "attack, disrupt", "menyerang, mengganggu"],
    ["no getting around scan limits", "any limit on the number of receipt scans", "apa-apa had bilangan imbasan resit"],
    ["nothing illegal", "any material that is unlawful", "bahan yang menyalahi undang-undang"],
    ["accounts may be blocked", "may block the account", "boleh menyekat akaun"],
    ["no uptime promise", "does not undertake that the Service will be uninterrupted", "tidak mengaku janji"],
    ["liability limited only as law allows", "To the extent permitted by the laws of Malaysia", "Setakat yang dibenarkan oleh undang-undang Malaysia"],
    ["rights that can't be excluded stay", "cannot lawfully be excluded", "tidak boleh dikecualikan"],
    ["30 days' notice of closing", "thirty (30) days", "tiga puluh (30) hari"],
    ["changes told on the dashboard", "a notice displayed on the dashboard", "notis yang dipaparkan pada papan pemuka"],
    ["English prevails", "the English version shall prevail", "versi bahasa Inggeris hendaklah terpakai"],
    ["Malaysian law", "in accordance with the laws of Malaysia", "mengikut undang-undang Malaysia"],
  ])("say, in both languages: %s", async (_point, english, malay) => {
    expect(await textOf("/terms")).toContain(english);
    expect(await textOf("/ms/terms")).toContain(malay);
  });

  it("never claim a lawyer reviewed them", async () => {
    expect(await textOf("/terms")).not.toMatch(/lawyer|solicitor|reviewed/i);
    expect(await textOf("/ms/terms")).not.toMatch(/peguam/i);
  });
});

describe("the privacy page", () => {
  it.each([
    ["the Google email and nothing else", "does not request your name, contacts or files", "tidak meminta nama, kenalan atau fail anda"],
    ["vehicles", "insurer and service schedule", "syarikat insurans serta jadual servis"],
    ["services", "workshops, costs, line items and notes", "bengkel, kos, butiran dan catatannya"],
    ["photos, seen only by their owner", "visible only to you", "hanya boleh dilihat oleh anda"],
    ["the sign-in cookie", "signed in for 30 days", "selama 30 hari"],
    ["the scan count", "a count of your receipt scans", "bilangan imbasan resit anda"],
    ["OpenRouter", "sent to OpenRouter", "dihantar kepada OpenRouter"],
    ["unsaved scans go within a day", "deleted within about a day", "dipadamkan dalam tempoh kira-kira sehari"],
    ["other photos aren't sent", "are not sent elsewhere", "tidak dihantar ke mana-mana tempat lain"],
    ["never sold or shared", "never sold or shared", "tidak sekali-kali dijual atau dikongsi"],
    ["no ads", "no advertising", "tidak memaparkan apa-apa iklan"],
    ["Cloudflare", "hosted on Cloudflare", "dihoskan di Cloudflare"],
    ["separate from Simpan Resit", "separate from Simpan Resit", "berasingan daripada Simpan Resit"],
    ["PostHog, in the US", "PostHog, in the United States", "PostHog, di Amerika Syarikat"],
    ["what's stored for Reminders", "the push address of that device, the encryption keys", "alamat tolak (push address) peranti tersebut, kunci penyulitan"],
    ["who carries Reminders", "push service operated by the maker of your browser, such as Apple or Google", "dikendalikan oleh pembuat pelayar anda, seperti Apple atau Google"],
    ["deleting the account and keeping a copy", "by using Delete my account on your Profile", "menggunakan Delete my account pada halaman Profile anda"],
    ["the Data export", "you may use Download my data", "anda boleh menggunakan Download my data"],
    ["PostHog data goes too", "removed within a few days", "dalam tempoh beberapa hari"],
  ])("says, in both languages: %s", async (_point, english, malay) => {
    expect(await textOf("/privacy")).toContain(english);
    expect(await textOf("/ms/privacy")).toContain(malay);
  });

  it("offers email to an Owner who can't sign in to delete their account", async () => {
    for (const path of ["/privacy", "/ms/privacy"]) {
      const html = await (await app.request(path, {}, env)).text();
      expect(html).toContain(`href="mailto:${env.CONTACT_EMAIL}?subject=Lejar%20account%20deletion"`);
      expect(html).not.toContain("Nothing is saved until");
    }
  });

  it("is linked from the sign-in page", async () => {
    expect(await (await app.request("/login", {}, env)).text()).toContain('href="/privacy"');
  });
});

describe("agreeing to the Terms at sign-in", () => {
  const AGREEMENT = 'By signing in, you agree to the <a href="/terms">Terms</a>. <a href="/privacy">Privacy</a> says how your data is kept.';
  const count = (html: string, text: string) => html.split(text).length - 1;

  it.each(["/", "/login"])("is said by every Google sign-in button on %s", async (path) => {
    const html = await (await app.request(path, {}, env)).text();
    expect(count(html, "Sign in with Google")).toBe(path === "/" ? 2 : 1);
    // As many ways to Google as agreement lines: none skips it.
    expect(count(html, 'href="/auth/google"')).toBe(count(html, "Sign in with Google"));
    expect(count(html, AGREEMENT)).toBe(count(html, "Sign in with Google"));
  });

  it("is said again when sign-in failed and the button is offered again", async () => {
    const html = await (await app.request("/auth/google/callback?error=access_denied", {}, env)).text();
    expect(html).toContain(AGREEMENT);
  });

  it("isn't skipped by the homepage's top bar, which goes to the sign-in page", async () => {
    const html = await (await app.request("/", {}, env)).text();
    expect(html.slice(html.indexOf("<header"), html.indexOf("</header>"))).toContain('href="/login"');
  });
});

describe("links to the Terms and Privacy", () => {
  it("are in the homepage footer", async () => {
    const html = await (await app.request("/", {}, env)).text();
    const footer = html.slice(html.indexOf("<footer"));
    expect(footer).toContain('href="/terms"');
    expect(footer).toContain('href="/privacy"');
  });

  it("are rows under Account on Profile", async () => {
    const html = await (await app.request("/profile", { headers: await sessionHeaders(await makeUser()) }, env)).text();
    const account = html.slice(html.indexOf("<h2>Account</h2>"));
    expect(account).toContain('href="/terms"');
    expect(account).toContain('href="/privacy"');
  });
});

describe("the dashboard notice of the Terms", () => {
  const dashboardOf = async (createdAt: string, withVehicle = false) => {
    const user = await makeUser();
    await env.DB.prepare("UPDATE users SET created_at = ? WHERE id = ?").bind(createdAt, user).run();
    if (withVehicle) await postForm(app, "/vehicles", user, { type: "car", name: "Myvi" });
    return (await app.request("/", { headers: await sessionHeaders(user) }, env)).text();
  };

  it.each([false, true])("shows to an account made before they went live, linking to both (with a vehicle: %s)", async (withVehicle) => {
    const html = await dashboardOf("2026-12-01T03:00:00.000Z", withVehicle);
    const notice = html.match(/<aside[^>]*id="terms-notice"[\s\S]*?<\/aside>/)?.[0];
    expect(notice).toContain('href="/terms"');
    expect(notice).toContain('href="/privacy"');
    expect(notice).toContain("Dismiss");
    // Remembered on the device, like theme and text size.
    expect(notice).toContain("localStorage");
  });

  it("doesn't show to an account made after", async () => {
    expect(await dashboardOf("2026-12-20T03:00:00.000Z")).not.toContain("terms-notice");
    expect(await dashboardOf("2026-12-20T03:00:00.000Z", true)).not.toContain("terms-notice");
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
