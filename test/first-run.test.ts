import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { listReadings } from "../src/db";
import { createApp } from "../src/index";
import { itemsOf, makeUser, postForm, sessionHeaders } from "./helpers";

// Today is 18/11/2026 in KL.
const app = createApp({ now: () => new Date("2026-11-18T02:00:00Z") });
const post = (path: string, userId: number, fields: Record<string, string>) => postForm(app, path, userId, fields);
const page = async (path: string, userId: number) =>
  (await app.request(path, { headers: await sessionHeaders(userId) }, env)).text();

async function addVehicle(userId: number, fields: Record<string, string> = {}): Promise<number> {
  const res = await post("/vehicles", userId, { type: "car", name: "Myvi", ...fields });
  const id = res.headers.get("location")?.match(/^\/vehicles\/(\d+)\?added=1$/)?.[1];
  if (!id) throw new Error(`vehicle not created: ${res.status}`);
  return Number(id);
}

describe("Add vehicle's odometer field", () => {
  it("records an Odometer reading on its own, dated today", async () => {
    const user = await makeUser();
    const id = await addVehicle(user, { odometer_km: "42,000" });
    expect(await listReadings(env.DB, user, id)).toMatchObject([{ date: "2026-11-18", km: 42000, source: "manual" }]);
  });

  it("records nothing when left blank", async () => {
    const user = await makeUser();
    const id = await addVehicle(user);
    expect(await listReadings(env.DB, user, id)).toEqual([]);
  });

  it("refuses a km that isn't a whole number, keeping what was typed", async () => {
    const user = await makeUser();
    const res = await post("/vehicles", user, { type: "car", name: "Myvi", odometer_km: "lots" });
    expect(res.status).toBe(400);
    const html = await res.text();
    expect(html).toContain('value="lots"');
    expect(html).toContain("Odometer must be a whole number of km.");
  });

  it("is offered on the form", async () => {
    expect(await page("/vehicles/new", await makeUser())).toContain("Odometer now (km)");
  });
});

const baselines = async (vehicleId: number) =>
  Object.fromEntries((await itemsOf(vehicleId)).map((i) => [i.name, [i.baseline_date, i.baseline_km]]));

const answer = (user: number, id: number, when: string, km = "") => post(`/vehicles/${id}/oil`, user, { when, oil_km: km });

describe("answering when the oil was last changed", () => {
  it("saves each rough choice as the middle of its range, in one tap", async () => {
    const user = await makeUser();
    const cases = { "1m": "2026-11-03", "3m": "2026-09-18", "6m": "2026-07-03", "12m": "2026-02-18", "1y": "2025-11-18" };
    for (const [when, date] of Object.entries(cases)) {
      const id = await addVehicle(user);
      const res = await answer(user, id, when);
      expect(res.status).toBe(302);
      expect(res.headers.get("location")).toBe(`/vehicles/${id}?oil=1`);
      expect((await baselines(id))["Engine oil"]).toEqual([date, null]);
    }
  });

  it("gives a car's Oil filter the same Baseline, and touches nothing else", async () => {
    const user = await makeUser();
    const id = await addVehicle(user, { odometer_km: "42000" });
    await answer(user, id, "6m", "40,000");
    const b = await baselines(id);
    expect(b["Engine oil"]).toEqual(["2026-07-03", 40000]);
    expect(b["Oil filter"]).toEqual(["2026-07-03", 40000]);
    expect(b["Air filter"]).toEqual([null, null]);
  });

  it("leaves a motorbike's Oil filter alone, since its interval differs", async () => {
    const user = await makeUser();
    const id = await addVehicle(user, { type: "motorbike", name: "Wave" });
    await answer(user, id, "3m");
    const b = await baselines(id);
    expect(b["Engine oil"]).toEqual(["2026-09-18", null]);
    expect(b["Oil filter"]).toEqual([null, null]);
  });

  it("saves the km alone when not sure of the date, and nothing when there's no km either", async () => {
    const user = await makeUser();
    const withKm = await addVehicle(user);
    await answer(user, withKm, "unsure", "40000");
    expect((await baselines(withKm))["Engine oil"]).toEqual([null, 40000]);

    const blank = await addVehicle(user);
    const res = await answer(user, blank, "unsure");
    expect(res.headers.get("location")).toBe(`/vehicles/${blank}`);
    expect((await baselines(blank))["Engine oil"]).toEqual([null, null]);
  });

  it("refuses a km above the latest Odometer reading, saving nothing", async () => {
    const user = await makeUser();
    const id = await addVehicle(user, { odometer_km: "42000" });
    const res = await answer(user, id, "6m", "45000");
    expect(res.status).toBe(422);
    const html = await res.text();
    expect(html).toContain("be above the latest odometer reading (42,000 km)");
    expect(html).toContain('value="45000"');
    expect((await baselines(id))["Engine oil"]).toEqual([null, null]);
  });

  it("refuses a km that isn't a whole number", async () => {
    const user = await makeUser();
    const id = await addVehicle(user);
    expect((await answer(user, id, "6m", "lots")).status).toBe(400);
    expect((await baselines(id))["Engine oil"]).toEqual([null, null]);
  });

  it("changes nothing once the schedule has started, as from a stale tab", async () => {
    const user = await makeUser();
    const id = await addVehicle(user);
    await answer(user, id, "6m");
    const res = await answer(user, id, "unsure", "40000");
    expect(res.headers.get("location")).toBe(`/vehicles/${id}`);
    expect((await baselines(id))["Engine oil"]).toEqual(["2026-07-03", null]);
  });

  it("saves a choice tapped with the km left blank when there's a reading", async () => {
    const user = await makeUser();
    const id = await addVehicle(user, { odometer_km: "42000" });
    await answer(user, id, "3m");
    expect((await baselines(id))["Engine oil"]).toEqual(["2026-09-18", null]);
    expect(await page(`/vehicles/${id}?oil=1`, user)).toContain("Saved. Engine oil is next due by 18/03/2027.");
  });

  it("is 404 for someone else's vehicle", async () => {
    const id = await addVehicle(await makeUser());
    expect((await answer(await makeUser(), id, "6m")).status).toBe(404);
    expect((await baselines(id))["Engine oil"]).toEqual([null, null]);
  });
});

describe("the vehicle page before its schedule starts", () => {
  it("leads with the oil question, then Scan and Log by hand, with the rest folded away", async () => {
    const user = await makeUser();
    const id = await addVehicle(user);
    const html = await page(`/vehicles/${id}?added=1`, user);
    expect(html).toContain("When was the oil last changed?");
    expect(html).toContain(`action="/vehicles/${id}/oil"`);
    for (const label of ["Within the last month", "1–3 months ago", "3–6 months ago", "6–12 months ago", "Over a year ago"])
      expect(html).toContain(label);
    expect(html).toContain("Not sure, skip");
    expect(html).toContain(`href="/scan?vehicle=${id}"`);
    expect(html).toContain(`href="/services/new?vehicle=${id}"`);
    expect(html).toMatch(new RegExp(`href="/vehicles/${id}/edit">Edit details &amp; schedule</a>[\\s\\S]*start-more`));
    expect(html).toMatch(/<details class="start-more"><summary>Schedule, history and odometer<\/summary>[\s\S]*id="schedule"/);
  });

  it("opens the fold when the odometer form comes back with an error", async () => {
    const user = await makeUser();
    const id = await addVehicle(user);
    const res = await post(`/vehicles/${id}/readings`, user, { date: "18/11/2026", km: "" });
    expect(res.status).toBe(400);
    expect(await res.text()).toContain('<details class="start-more" open="">');
  });

  it("falls back to scan first and the Edit form when there's no Engine oil item", async () => {
    const user = await makeUser();
    const id = await addVehicle(user);
    const oil = (await itemsOf(id)).find((i) => i.name === "Engine oil")!;
    await env.DB.prepare("DELETE FROM service_items WHERE id = ?").bind(oil.id).run();
    const html = await page(`/vehicles/${id}`, user);
    expect(html).not.toContain("When was the oil last changed?");
    expect(html).toContain("Start with the last service");
    expect(html).toContain(`href="/vehicles/${id}/edit"`);
    expect((await answer(user, id, "6m")).headers.get("location")).toBe(`/vehicles/${id}`);
  });
});

describe("after answering the oil question", () => {
  it("unfolds the page and says when Engine oil is next due", async () => {
    const user = await makeUser();
    const id = await addVehicle(user, { odometer_km: "42000" });
    await answer(user, id, "6m", "40000");
    const html = await page(`/vehicles/${id}?oil=1`, user);
    expect(html).toContain("Saved. Engine oil is next due by 03/01/2027 or 50,000 km.");
    expect(html).not.toContain("When was the oil last changed?");
    expect(html).not.toContain("start-more");
    expect(html).toContain('id="schedule"');
  });

  it("asks for a reading when the km alone can't tell yet", async () => {
    const user = await makeUser();
    const id = await addVehicle(user);
    await answer(user, id, "unsure", "40000");
    const html = await page(`/vehicles/${id}?oil=1`, user);
    expect(html).toContain(`Saved. <a href="/vehicles/${id}#odometer">Add today`);
    expect(html).toContain("to see when engine oil is due.");
  });
});

describe("the whole first run", () => {
  it("goes from Add vehicle with an odometer, through one tap, to a due status on Home", async () => {
    const user = await makeUser();
    const id = await addVehicle(user, { odometer_km: "42000" });
    await answer(user, id, "12m", "35000");
    const home = await page("/", user);
    expect(home).not.toContain("Schedule not started");
    // 9 months ago, on a 6-month interval: overdue.
    expect(home).toContain(`<li class="due s-overdue"><span class="due-name">Engine oil</span>`);
  });

  it("leaves Home showing the schedule as not started when every step is left blank", async () => {
    const user = await makeUser();
    const id = await addVehicle(user);
    await answer(user, id, "unsure");
    expect(await page("/", user)).toContain("Schedule not started");
    expect(await page(`/vehicles/${id}`, user)).toContain("When was the oil last changed?");
  });
});

describe("a Baseline", () => {
  it("never appears as a visit in the history or the print view", async () => {
    const user = await makeUser();
    const id = await addVehicle(user, { odometer_km: "42000" });
    await answer(user, id, "6m", "40000");
    const history = await page(`/vehicles/${id}`, user);
    expect(history).toContain("First stamp goes here");
    expect(history).not.toContain("03/07/2026");
    const print = await page(`/vehicles/${id}/print`, user);
    expect(print).not.toContain("03/07/2026");
    expect(print).not.toContain("40,000 km");
  });
});
