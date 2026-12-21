import { describe, expect, it } from "vitest";
import type { DueData, Reading, ServiceItem, Vehicle } from "../src/db";
import { dueSnapshot, type LastDone } from "../src/lib/due";

const TODAY = "2026-11-18";

const vehicle = (v: Partial<Vehicle> = {}): Vehicle => ({
  id: 1,
  user_id: 1,
  type: "car",
  name: "Myvi",
  plate: "",
  make: "",
  model: "",
  year: null,
  roadtax_expiry: null,
  insurance_expiry: null,
  insurer: "",
  archived: 0,
  photo_key: null,
  ...v,
});

const item = (id: number, name: string, i: Partial<ServiceItem> = {}): ServiceItem => ({
  id,
  vehicle_id: 1,
  name,
  interval_km: null,
  interval_months: null,
  baseline_date: null,
  baseline_km: null,
  sort: id,
  ...i,
});

let readingId = 0;
const reading = (date: string, km: number, source: Reading["source"] = "service"): Reading => ({
  id: ++readingId,
  vehicle_id: 1,
  date,
  km,
  source,
  service_id: source === "service" ? readingId : null,
});

const data = (d: Partial<Omit<DueData, "lastDone">> & { lastDone?: [number, LastDone][] } = {}): DueData => ({
  vehicle: d.vehicle ?? vehicle(),
  items: d.items ?? [],
  lastDone: new Map(d.lastDone ?? []),
  readings: d.readings ?? [],
});

const oil = item(1, "Engine oil", { interval_km: 10_000, interval_months: 6 });
const brakeFluid = item(2, "Brake fluid", { interval_months: 24 });
const wipers = item(3, "Wiper blades", { interval_months: 12 });

describe("a vehicle's Due snapshot", () => {
  it("isn't started with nothing logged and no Baseline, even with a manual Odometer reading", () => {
    const snap = dueSnapshot(data({ items: [oil, brakeFluid], readings: [reading("2026-11-01", 50_000, "manual")] }), TODAY);
    expect(snap.started).toBe(false);
    expect(snap.items.map((i) => i.status)).toEqual(["unknown", "unknown"]);
  });

  it("is started by a logged Service, or by a Baseline alone", () => {
    expect(dueSnapshot(data({ items: [oil], readings: [reading("2026-11-01", 50_000)] }), TODAY).started).toBe(true);
    const baseline = item(1, "Engine oil", { interval_months: 6, baseline_date: "2026-08-01" });
    expect(dueSnapshot(data({ items: [baseline] }), TODAY).started).toBe(true);
  });

  it("lists Schedule items most urgent first, whatever the schedule's order", () => {
    const snap = dueSnapshot(
      data({
        items: [wipers, oil, brakeFluid],
        lastDone: [
          [wipers.id, { date: "2026-09-01", km: 50_000 }], // ok: due next September
          [oil.id, { date: "2026-03-01", km: 45_000 }], // overdue by date
          [brakeFluid.id, { date: "2024-11-25", km: 30_000 }], // due soon: 7 days left
        ],
        readings: [reading("2026-11-01", 50_000)],
      }),
      TODAY,
    );
    expect(snap.items.map((i) => [i.name, i.status])).toEqual([
      ["Engine oil", "overdue"],
      ["Brake fluid", "soon"],
      ["Wiper blades", "ok"],
    ]);
  });

  it("works out a km-less Service's km from the readings either side of it", () => {
    const snap = dueSnapshot(
      data({
        items: [oil],
        lastDone: [[oil.id, { date: "2026-06-11", km: null }]],
        readings: [reading("2026-06-01", 40_000, "manual"), reading("2026-06-21", 42_000, "manual")],
      }),
      TODAY,
    );
    expect(snap.items[0]).toMatchObject({ lastKm: 41_000, dueKm: 51_000 });
  });

  it("estimates today's km, and says whether the latest reading is stale", () => {
    expect(dueSnapshot(data(), TODAY)).toMatchObject({ estKm: null, odometer: "none", lastReadingDate: null });

    const fresh = dueSnapshot(data({ readings: [reading("2026-11-10", 50_000)] }), TODAY);
    expect(fresh).toMatchObject({ estKm: 50_000, odometer: "fresh", lastReadingDate: "2026-11-10" });

    const stale = dueSnapshot(data({ readings: [reading("2026-05-01", 40_000), reading("2026-09-01", 46_000)] }), TODAY);
    expect(stale).toMatchObject({ odometer: "stale", lastReadingDate: "2026-09-01" });
    expect(stale.estKm).toBeGreaterThan(46_000);
  });

  it("gives each Renewal its status, with Last call in its final 3 days only", () => {
    const renewal = (expiry: string | null) =>
      dueSnapshot(data({ vehicle: vehicle({ roadtax_expiry: expiry, insurance_expiry: "2027-06-01" }) }), TODAY).roadtax;
    expect(renewal(null)).toEqual({ status: "unset", date: null, daysLeft: null, lastCall: false });
    expect(renewal("2026-12-01")).toMatchObject({ status: "soon", daysLeft: 13, lastCall: false });
    expect(renewal("2026-11-22")).toMatchObject({ status: "soon", daysLeft: 4, lastCall: false });
    expect(renewal("2026-11-21")).toMatchObject({ status: "soon", daysLeft: 3, lastCall: true });
    expect(renewal("2026-11-18")).toMatchObject({ status: "overdue", lastCall: false });

    const insurance = dueSnapshot(data({ vehicle: vehicle({ insurance_expiry: "2027-06-01" }) }), TODAY).insurance;
    expect(insurance).toMatchObject({ status: "ok", date: "2027-06-01", lastCall: false });
  });
});
