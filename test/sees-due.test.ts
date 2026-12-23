import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { addReading, archiveVehicle, createService, restoreVehicle } from "../src/db";
import { createApp } from "../src/index";
import { seesDue } from "../src/sees-due";
import { makeUser, makeVehicle, postForm } from "./helpers";

// 20/12/2026, mid-morning in Kuala Lumpur.
const app = createApp({ now: () => new Date("2026-12-20T02:00:00Z") });

/** Saves that can move a Due point: once one goes through, the Due statuses it left count as seen. */
const MOVES_DUE = [
  "/vehicles",
  "/vehicles/:id{[0-9]+}",
  "/vehicles/:id{[0-9]+}/oil",
  "/vehicles/:id{[0-9]+}/readings",
  "/readings/:id{[0-9]+}/delete",
  "/vehicles/:id{[0-9]+}/restore",
  "/services",
  "/services/:id{[0-9]+}",
  "/services/:id{[0-9]+}/delete",
];

/** POSTs that can't: nothing they change is a Due point, or (archive) the vehicle is never told. */
const NEVER_MOVES_DUE = [
  "/auth/dev",
  "/logout",
  "/vehicles/:id{[0-9]+}/archive",
  "/scan",
  "/account/delete",
  "/categories/:id{[0-9]+}",
  "/categories/:id{[0-9]+}/delete",
  "/reminders/devices",
  "/reminders/devices/check",
  "/reminders/devices/delete",
  "/reminders/test",
];

describe("which saves count the Due statuses they leave as seen", () => {
  const posts = app.routes.filter((r) => r.method === "POST");

  it("has every POST route decided, so a new one can't be added without choosing", () => {
    expect([...new Set(posts.map((r) => r.path))].sort()).toEqual([...MOVES_DUE, ...NEVER_MOVES_DUE].sort());
  });

  it("runs on exactly the saves that can move a Due point", () => {
    const seeing = new Set(posts.filter((r) => r.handler === seesDue).map((r) => r.path));
    expect([...seeing].sort()).toEqual([...MOVES_DUE].sort());
  });
});

describe("a save that can move a Due point", () => {
  /** The owner's Reminder marks: what counts as seen or told, by subject. */
  const marks = async (vehicleId: number) =>
    (
      await env.DB.prepare("SELECT subject, due_point FROM reminder_marks WHERE vehicle_id = ? ORDER BY subject")
        .bind(vehicleId)
        .all<{ subject: string; due_point: string }>()
    ).results;

  /** An Owner with a car whose road tax is due soon, and nothing marked seen yet. */
  async function ownerWithRoadTaxDue() {
    const user = await makeUser();
    const car = await makeVehicle(user);
    await env.DB.prepare("UPDATE vehicles SET roadtax_expiry = '2027-01-05' WHERE id = ?").bind(car.id).run();
    expect(await marks(car.id)).toEqual([]);
    return { user, car: car.id };
  }

  const ROAD_TAX_SEEN = [{ subject: "roadtax", due_point: "2027-01-05" }];
  const visit = { date: "2026-12-01", odometer_km: "50000", total: "100" };

  async function savedService(user: number, car: number) {
    const id = await createService(env.DB, user, car, {
      date: "2026-12-01",
      odometer_km: 50_000,
      workshop: "",
      total_sen: 10_000,
      notes: "",
      receipt_key: null,
      lines: [],
      new_categories: [],
    });
    return id!;
  }

  // Each route, saved successfully, marks what's showing as seen.
  const saves: [string, (user: number, car: number) => Promise<Response>][] = [
    ["adding a vehicle", (user) => postForm(app, "/vehicles", user, { type: "car", name: "Kancil" })],
    [
      "editing a vehicle",
      (user, car) => postForm(app, `/vehicles/${car}`, user, { type: "car", name: "Myvi", roadtax_expiry: "2027-01-05" }),
    ],
    ["answering the oil question", (user, car) => postForm(app, `/vehicles/${car}/oil`, user, { when: "", oil_km: "" })],
    ["adding an Odometer reading", (user, car) => postForm(app, `/vehicles/${car}/readings`, user, { date: "2026-12-01", km: "50000" })],
    [
      "deleting an Odometer reading",
      async (user, car) => {
        await addReading(env.DB, user, car, "2026-12-01", 50_000);
        const reading = await env.DB.prepare("SELECT id FROM odometer_readings WHERE vehicle_id = ?").bind(car).first<{ id: number }>();
        return postForm(app, `/readings/${reading!.id}/delete`, user, {});
      },
    ],
    [
      "restoring an archived vehicle",
      async (user, car) => {
        await archiveVehicle(env.DB, user, car);
        return postForm(app, `/vehicles/${car}/restore`, user, {});
      },
    ],
    ["logging a Service", (user, car) => postForm(app, "/services", user, { vehicle_id: String(car), ...visit })],
    ["editing a Service", async (user, car) => postForm(app, `/services/${await savedService(user, car)}`, user, visit)],
    ["deleting a Service", async (user, car) => postForm(app, `/services/${await savedService(user, car)}/delete`, user, {})],
  ];

  for (const [what, save] of saves) {
    it(`marks the Due statuses showing as seen once it goes through: ${what}`, async () => {
      const { user, car } = await ownerWithRoadTaxDue();
      const res = await save(user, car);
      expect(res.status).toBe(302);
      expect(await marks(car)).toEqual(ROAD_TAX_SEEN);
    });
  }

  it("marks nothing when the form comes back with errors", async () => {
    const { user, car } = await ownerWithRoadTaxDue();
    const res = await postForm(app, "/services", user, { vehicle_id: String(car), ...visit, total: "abc" });
    expect(res.status).toBe(400);
    expect(await marks(car)).toEqual([]);
  });

  it("marks nothing after a POST that can't move a Due point", async () => {
    const { user, car } = await ownerWithRoadTaxDue();
    const res = await postForm(app, `/vehicles/${car}/archive`, user, {});
    expect(res.status).toBe(302);
    await restoreVehicle(env.DB, user, car);
    expect(await marks(car)).toEqual([]);
  });
});
