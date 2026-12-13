import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/index";
import { makeUser, postForm, sessionHeaders } from "./helpers";

const app = createApp({ now: () => new Date("2026-11-18T02:00:00Z") });
const post = (path: string, userId: number, fields: Record<string, string>) => postForm(app, path, userId, fields);
const page = async (path: string, userId: number) =>
  (await app.request(path, { headers: await sessionHeaders(userId) }, env)).text();

async function addVehicle(userId: number, type = "car"): Promise<number> {
  const res = await post("/vehicles", userId, { type, name: "Myvi" });
  return Number(res.headers.get("location")!.match(/^\/vehicles\/(\d+)\?added=1$/)![1]);
}

/** Logs a Service on the vehicle with these Tyres lines (description, brand, spec, position). */
async function logTyres(userId: number, vehicleId: number, lines: [string, string, string, string][], km = "84210") {
  const fields: Record<string, string> = {
    vehicle_id: String(vehicleId),
    date: "2026-10-02",
    odometer_km: km,
    workshop: "Tayar Jaya",
    total: "",
    no_km: km === "" ? "1" : "",
  };
  lines.forEach(([description, brand, spec, position], i) => {
    Object.assign(fields, {
      [`line.${i}.description`]: description,
      [`line.${i}.category`]: "Tyres",
      [`line.${i}.brand`]: brand,
      [`line.${i}.spec`]: spec,
      [`line.${i}.position`]: position,
    });
  });
  expect((await post("/services", userId, fields)).status).toBe(302);
}

/** The Tyres card's markup on the vehicle page, or undefined when there's none. */
const tyresCard = (html: string) => html.match(/<section id="tyres"[\s\S]*?<\/section>/)?.[0];

describe("the Tyres card on the vehicle page", () => {
  it("shows the tyre fitted at each position, and Not recorded where there's none", async () => {
    const user = await makeUser();
    const car = await addVehicle(user);
    await logTyres(user, car, [["Michelin Primacy 4 x2", "Michelin", "2055516", "Front"]]);

    const card = tyresCard(await page(`/vehicles/${car}`, user))!;
    expect(card).toContain("Front left");
    expect(card).toContain("Michelin · 205/55 R16");
    expect(card).toContain("02/10/2026 · 1 month ago");
    expect(card).toContain("at 84,210 km");
    expect(card.match(/Not recorded/g)).toHaveLength(2);
    expect(card).toContain(`href="/vehicles/${car}?category=Tyres#history"`);
  });

  it("shows no km when the Service has no Odometer reading", async () => {
    const user = await makeUser();
    const bike = await addVehicle(user, "motorbike");
    await logTyres(user, bike, [["Pirelli rear", "Pirelli", "130/70-17", "Rear"]], "");

    const card = tyresCard(await page(`/vehicles/${bike}`, user))!;
    expect(card).toContain("Pirelli · 130/70-17");
    expect(card).toContain("02/10/2026 · 1 month ago");
    expect(card).not.toContain(" km");
  });

  it("counts tyres with no position in a hint under the card", async () => {
    const user = await makeUser();
    const car = await addVehicle(user);
    await logTyres(user, car, [
      ["Michelin x2", "Michelin", "2055516", "Front"],
      ["Spare", "Bridgestone", "", ""],
    ]);

    const card = tyresCard(await page(`/vehicles/${car}`, user))!;
    expect(card).toContain("1 tyre has no position. Add one on its Service to show it here.");
  });

  it("isn't shown until a Fitted tyre is recorded", async () => {
    const user = await makeUser();
    const car = await addVehicle(user);
    expect(tyresCard(await page(`/vehicles/${car}`, user))).toBeUndefined();

    await logTyres(user, car, [
      ["Wheel alignment", "", "", "All"],
      ["Spare", "Bridgestone", "", ""],
    ]);
    expect(tyresCard(await page(`/vehicles/${car}`, user))).toBeUndefined();
  });

  it("isn't added to the dashboard or the printed history", async () => {
    const user = await makeUser();
    const car = await addVehicle(user);
    await logTyres(user, car, [["Michelin x2", "Michelin", "2055516", "Front"]]);

    for (const path of ["/", `/vehicles/${car}/print`]) {
      const html = await page(path, user);
      expect(tyresCard(html)).toBeUndefined();
      expect(html).not.toContain("Not recorded");
    }
  });
});
