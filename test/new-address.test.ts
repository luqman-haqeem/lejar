import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/index";

const app = createApp();

describe("the old workers.dev address", () => {
  it("sends a page to the same path on the new address, permanently", async () => {
    const res = await app.request("https://lejar.someone.workers.dev/vehicles/3?tab=history", {}, env);
    expect(res.status).toBe(301);
    expect(res.headers.get("location")).toBe(`${env.APP_ORIGIN}/vehicles/3?tab=history`);
  });

  it("stays on the new address when the path looks like another host", async () => {
    const res = await app.request("https://lejar.someone.workers.dev//evil.example/x?a=1", {}, env);
    expect(res.status).toBe(301);
    expect(res.headers.get("location")).toBe("https://lejar.example//evil.example/x?a=1");
  });

  it("keeps the method of a form post", async () => {
    const res = await app.request("https://lejar.someone.workers.dev/services/new", { method: "POST" }, env);
    expect(res.status).toBe(308);
    expect(res.headers.get("location")).toBe(`${env.APP_ORIGIN}/services/new`);
  });

  it("leaves every other address alone", async () => {
    expect((await app.request("https://lejar.example/healthz", {}, env)).status).toBe(200);
    expect((await app.request("http://localhost:8787/healthz", {}, env)).status).toBe(200);
  });
});
