import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { addReading as addReadingRow, createService, createVehicle, type VehicleDetails } from "../src/db";
import { type Reminder, remindersFor, runReminders, turnOnReminders } from "../src/reminders";
import { createApp } from "../src/index";
import { itemsOf, makeUser, postForm } from "./helpers";

async function addCar(userId: number, details: Partial<VehicleDetails> = {}) {
  return createVehicle(env.DB, userId, {
    type: "car",
    name: "Myvi",
    plate: "",
    make: "",
    model: "",
    year: null,
    roadtax_expiry: null,
    insurance_expiry: null,
    insurer: "",
    ...details,
  });
}

const addBike = (userId: number) => addCar(userId, { type: "motorbike" });

async function ownerOf(vehicleId: number) {
  const row = await env.DB.prepare("SELECT user_id FROM vehicles WHERE id = ?").bind(vehicleId).first<{ user_id: number }>();
  return row!.user_id;
}

const addReading = async (vehicleId: number, date: string, km: number) =>
  addReadingRow(env.DB, await ownerOf(vehicleId), vehicleId, date, km);

/** Logs a Service with one line that resets the named item. */
async function logService(vehicleId: number, date: string, itemName: string) {
  const item = (await itemsOf(vehicleId)).find((i) => i.name === itemName)!;
  const line = {
    description: itemName,
    cost_sen: null,
    service_item_id: item.id,
    part_brand: null,
    part_spec: null,
    part_position: null,
    warranty_until: null,
    category: null,
  };
  await createService(env.DB, await ownerOf(vehicleId), vehicleId, {
    date,
    odometer_km: null,
    workshop: "",
    total_sen: 0,
    notes: "",
    receipt_key: null,
    lines: [line],
    new_categories: [],
  });
}

/** What a run on `today` tells the owner, as "vehicle · thing · status". */
const told = async (userId: number, today: string) =>
  (await remindersFor(env.DB, userId, today)).map((r) => `${r.vehicleName} · ${r.thing} · ${r.status}`);

describe("Renewals", () => {
  it("tells road tax entering Due soon, 30 days before it expires", async () => {
    const user = await makeUser();
    await addCar(user, { roadtax_expiry: "2026-12-31" });
    await turnOnReminders(env.DB, user, "2026-11-30");

    expect(await told(user, "2026-11-30")).toEqual([]);
    expect(await told(user, "2026-12-01")).toEqual(["Myvi · Road tax · soon"]);
  });

  it("tells Last call 3 days before expiry and Overdue on the day, each once", async () => {
    const user = await makeUser();
    await addCar(user, { insurance_expiry: "2026-12-31" });
    await turnOnReminders(env.DB, user, "2026-12-10");

    expect(await told(user, "2026-12-27")).toEqual([]);
    expect(await told(user, "2026-12-28")).toEqual(["Myvi · Insurance · last_call"]);
    expect(await told(user, "2026-12-29")).toEqual([]);
    expect(await told(user, "2026-12-31")).toEqual(["Myvi · Insurance · overdue"]);
    expect(await told(user, "2027-01-01")).toEqual([]);
  });
});

/** Sets an item's "last done" point by name, as the owner would on the schedule form. */
async function setBaseline(vehicleId: number, name: string, date: string | null, km: number | null = null) {
  await env.DB.prepare("UPDATE service_items SET baseline_date = ?, baseline_km = ? WHERE vehicle_id = ? AND name = ?")
    .bind(date, km, vehicleId, name)
    .run();
}

describe("Schedule items", () => {
  it("tells an item due by date entering Due soon 14 days out, then Overdue the day after", async () => {
    const user = await makeUser();
    const car = await addCar(user);
    // Brake fluid is every 24 months, by date only: due 15/01/2027.
    await setBaseline(car, "Brake fluid", "2025-01-15");
    await turnOnReminders(env.DB, user, "2026-12-01");

    expect(await told(user, "2026-12-31")).toEqual([]);
    expect(await told(user, "2027-01-01")).toEqual(["Myvi · Brake fluid · soon"]);
    expect(await told(user, "2027-01-15")).toEqual([]);
    expect(await told(user, "2027-01-16")).toEqual(["Myvi · Brake fluid · overdue"]);
  });

  it("tells Due soon once per Due point, even when the km estimate goes back to OK and drifts back", async () => {
    const user = await makeUser();
    const bike = await addBike(user);
    // Spark plug every 12,000 km: due at 20,000 km (due soon within 300 km on a motorbike).
    await setBaseline(bike, "Spark plug", "2026-06-01", 8_000);
    await addReading(bike, "2026-11-01", 19_000);
    await addReading(bike, "2026-11-15", 19_500);
    await turnOnReminders(env.DB, user, "2026-11-15");

    // Estimate on 25/11 is about 19,857 km: due soon.
    expect(await told(user, "2026-11-25")).toEqual(["Myvi · Spark plug · soon"]);
    // A real reading lower than the estimate puts it back to OK...
    await addReading(bike, "2026-11-26", 19_600);
    expect(await told(user, "2026-11-26")).toEqual([]);
    // ...and when the estimate drifts back into Due soon it isn't told again.
    expect(await told(user, "2026-12-01")).toEqual([]);
    await addReading(bike, "2026-12-05", 20_050);
    expect(await told(user, "2026-12-05")).toEqual(["Myvi · Spark plug · overdue"]);
  });

  it("starts a new Due point when a Service resets the item", async () => {
    const user = await makeUser();
    const car = await addCar(user);
    await setBaseline(car, "Brake fluid", "2025-01-15");
    await turnOnReminders(env.DB, user, "2026-12-01");
    expect(await told(user, "2027-01-16")).toEqual(["Myvi · Brake fluid · overdue"]);

    // Done on 20/01/2027; next due 20/01/2029. The run after the reset tells nothing (it's OK).
    await logService(car, "2027-01-20", "Brake fluid");
    expect(await told(user, "2027-01-20")).toEqual([]);
    expect(await told(user, "2029-01-06")).toEqual(["Myvi · Brake fluid · soon"]);
  });
});

describe("catch-up and what the owner already saw", () => {
  it("tells only Overdue when it went from OK straight to Overdue between runs", async () => {
    const user = await makeUser();
    await addCar(user, { roadtax_expiry: "2026-12-31" });
    await turnOnReminders(env.DB, user, "2026-11-01");

    expect(await told(user, "2027-01-02")).toEqual(["Myvi · Road tax · overdue"]);
    expect(await told(user, "2027-01-03")).toEqual([]);
  });

  it("doesn't tell a status already showing when reminders were turned on, but tells later ones", async () => {
    const user = await makeUser();
    await addCar(user, { roadtax_expiry: "2026-12-31" });
    await turnOnReminders(env.DB, user, "2026-12-10");

    expect(await told(user, "2026-12-10")).toEqual([]);
    expect(await told(user, "2026-12-28")).toEqual(["Myvi · Road tax · last_call"]);
  });
});

describe("setting a Due point in the app", () => {
  // 20/12/2026, mid-morning in Kuala Lumpur.
  const app = createApp({ now: () => new Date("2026-12-20T02:00:00Z") });

  it("counts the status showing when it was set as seen, and still tells later ones", async () => {
    const user = await makeUser();
    await turnOnReminders(env.DB, user, "2026-12-01");
    // Added with road tax expiring in 4 days: Due soon is showing as the owner saves it.
    await postForm(app, "/vehicles", user, { type: "car", name: "Myvi", roadtax_expiry: "2026-12-24" });

    expect(await told(user, "2026-12-21")).toEqual(["Myvi · Road tax · last_call"]);
  });

  it("doesn't tell Due soon for an expiry typed 20 days away", async () => {
    const user = await makeUser();
    await turnOnReminders(env.DB, user, "2026-12-01");
    await postForm(app, "/vehicles", user, { type: "car", name: "Myvi", roadtax_expiry: "2027-01-09" });

    expect(await told(user, "2026-12-21")).toEqual([]);
  });
});

describe("never reminded", () => {
  it("leaves out archived vehicles", async () => {
    const user = await makeUser();
    const car = await addCar(user, { roadtax_expiry: "2026-12-31" });
    await turnOnReminders(env.DB, user, "2026-11-01");
    await env.DB.prepare("UPDATE vehicles SET archived = 1 WHERE id = ?").bind(car).run();

    expect(await told(user, "2026-12-01")).toEqual([]);
  });

  it("leaves out Unknown items", async () => {
    const user = await makeUser();
    await addCar(user);
    await turnOnReminders(env.DB, user, "2026-11-01");

    // A new car's schedule has no last-done points: every item is Unknown.
    expect(await told(user, "2030-01-01")).toEqual([]);
  });

  it("tells owners only about their own vehicles", async () => {
    const me = await makeUser();
    const them = await makeUser();
    await addCar(me, { name: "Myvi", roadtax_expiry: "2026-12-31" });
    await addCar(them, { name: "Axia", roadtax_expiry: "2026-12-31" });
    await turnOnReminders(env.DB, me, "2026-11-01");
    await turnOnReminders(env.DB, them, "2026-11-01");

    expect(await told(me, "2026-12-01")).toEqual(["Myvi · Road tax · soon"]);
    expect(await told(them, "2026-12-01")).toEqual(["Axia · Road tax · soon"]);
  });
});

describe("the daily run", () => {
  type Sent = { userId: number; reminder: Reminder };

  /** Turns reminders on for one more of the owner's devices. */
  async function addDevice(userId: number) {
    await env.DB.prepare(
      "INSERT INTO reminder_devices (user_id, endpoint, p256dh, auth, created_at) VALUES (?, ?, 'key', 'auth', ?)",
    )
      .bind(userId, `https://push.example/${crypto.randomUUID()}`, new Date().toISOString())
      .run();
  }

  /** Runs the cron at 09:00 in Kuala Lumpur on `day`, collecting what it sends. */
  async function runOn(
    day: string,
    send?: (userId: number, r: Reminder) => Promise<void>,
    { at = "01:00", ownersPerRun = 1000 } = {},
  ) {
    const sent: Sent[] = [];
    await runReminders(
      env.DB,
      new Date(`${day}T${at}:00Z`),
      async (userId, reminder) => {
        await send?.(userId, reminder);
        sent.push({ userId, reminder });
      },
      ownersPerRun,
    );
    return sent;
  }

  it("sends one Reminder to an owner with reminders on, and none to an owner without", async () => {
    const on = await makeUser();
    const off = await makeUser();
    const car = await addCar(on, { name: "Myvi", roadtax_expiry: "2031-01-04" });
    await addCar(off, { name: "Axia", roadtax_expiry: "2031-01-04" });
    await addDevice(on);
    await turnOnReminders(env.DB, on, "2030-12-01");
    await turnOnReminders(env.DB, off, "2030-12-01");

    const sent = (await runOn("2031-01-01")).filter((s) => s.userId === on || s.userId === off);
    expect(sent).toEqual([
      { userId: on, reminder: { title: "Myvi: road tax expires in 3 days", body: "", url: `/#vehicle-${car}` } },
    ]);
  });

  it("lists several things one per line, with km left for a km estimate", async () => {
    const user = await makeUser();
    const car = await addCar(user, { name: "Myvi" });
    const bike = await addCar(user, { name: "Y15", type: "motorbike" });
    await setBaseline(car, "Brake fluid", "2029-01-20"); // due 20/01/2031
    await setBaseline(bike, "Spark plug", "2030-06-01", 8_000); // due at 20,000 km
    await addReading(bike, "2030-11-01", 19_000);
    await addDevice(user);
    await turnOnReminders(env.DB, user, "2030-12-01");

    await addReading(bike, "2031-01-21", 19_800);
    const [sent] = (await runOn("2031-01-21")).filter((s) => s.userId === user);
    expect(sent.reminder).toEqual({
      title: "2 things due on your vehicles",
      body: "Myvi · Brake fluid overdue\nY15 · Spark plug due soon, about 200 km left",
      url: "/",
    });
  });

  it("tells again the next day what a failed send didn't deliver, and still reaches other owners", async () => {
    const failing = await makeUser();
    const fine = await makeUser();
    await addCar(failing, { name: "Myvi", roadtax_expiry: "2032-01-31" });
    await addCar(fine, { name: "Axia", roadtax_expiry: "2032-01-31" });
    for (const u of [failing, fine]) {
      await addDevice(u);
      await turnOnReminders(env.DB, u, "2031-12-01");
    }

    const first = await runOn("2032-01-01", async (userId) => {
      if (userId === failing) throw new Error("push service down");
    });
    expect(first.filter((s) => s.userId === fine)).toHaveLength(1);

    const next = (await runOn("2032-01-02")).filter((s) => s.userId === failing || s.userId === fine);
    expect(next.map((s) => [s.userId, s.reminder.title])).toEqual([[failing, "Myvi: road tax expires in 29 days"]]);
  });

  it("names the reading behind a km estimate when it's stale", async () => {
    const user = await makeUser();
    const bike = await addCar(user, { name: "Y15", type: "motorbike" });
    await setBaseline(bike, "Spark plug", "2030-06-01", 8_000); // due at 20,000 km
    await addReading(bike, "2030-11-01", 19_000);
    await addReading(bike, "2030-12-10", 19_600);
    await addDevice(user);
    await turnOnReminders(env.DB, user, "2030-12-10");

    // No reading since 10/12: the estimate (about 20,150 km) is past the Due point.
    const [sent] = (await runOn("2031-01-15")).filter((s) => s.userId === user);
    expect(sent.reminder.title).toBe("Y15: spark plug overdue (from your 10 Dec reading)");
  });

  it("spreads owners over the morning's runs, each handled once a day", async () => {
    // Only these owners have reminders on, so the runs' order is theirs alone.
    await env.DB.prepare("DELETE FROM reminder_devices").run();
    const owners = [await makeUser(), await makeUser()];
    for (const u of owners) {
      await addCar(u, { roadtax_expiry: "2033-01-31" });
      await addDevice(u);
      await turnOnReminders(env.DB, u, "2032-12-01");
    }

    const one = { ownersPerRun: 1 };
    const first = await runOn("2033-01-01", undefined, { ...one, at: "01:00" });
    const second = await runOn("2033-01-01", undefined, { ...one, at: "01:10" });
    const third = await runOn("2033-01-01", undefined, { ...one, at: "01:20" });

    expect(first).toHaveLength(1);
    expect(second).toHaveLength(1);
    expect([first[0].userId, second[0].userId].sort()).toEqual([...owners].sort());
    expect(third).toEqual([]);
  });

  it("counts an owner whose send failed as handled for the day, so later runs reach others", async () => {
    await env.DB.prepare("DELETE FROM reminder_devices").run();
    const failing = await makeUser();
    const fine = await makeUser();
    for (const u of [failing, fine]) {
      await addCar(u, { roadtax_expiry: "2034-01-31" });
      await addDevice(u);
      await turnOnReminders(env.DB, u, "2033-12-01");
    }
    const attempts: number[] = [];
    const failFor = async (userId: number) => {
      attempts.push(userId);
      if (userId === failing) throw new Error("push service down");
    };

    for (const at of ["01:00", "01:10", "01:20"]) await runOn("2034-01-01", failFor, { ownersPerRun: 1, at });
    expect(attempts.sort()).toEqual([failing, fine].sort());
  });

  it("doesn't pick an owner again whose run was killed part-way, and carries on with the next", async () => {
    await env.DB.prepare("DELETE FROM reminder_devices").run();
    const owners = [await makeUser(), await makeUser()];
    for (const u of owners) {
      await addCar(u, { roadtax_expiry: "2035-01-31" });
      await addDevice(u);
      await turnOnReminders(env.DB, u, "2034-12-01");
    }
    // Workers kills a run over its CPU limit where it stands, with nothing thrown: a send that never comes back.
    const stuck = await new Promise<number>((killed) => {
      const dies = (userId: number) => {
        killed(userId);
        return new Promise<void>(() => {});
      };
      void runOn("2035-01-01", dies, { ownersPerRun: 1 });
    });

    const sent = await runOn("2035-01-01", undefined, { ownersPerRun: 1, at: "01:10" });
    expect(sent.map((s) => s.userId)).toEqual(owners.filter((u) => u !== stuck));
    // Nothing was recorded as told, so the next day tells the owner whose run died.
    expect((await runOn("2035-01-02")).map((s) => s.userId)).toEqual([stuck]);
  });
});
