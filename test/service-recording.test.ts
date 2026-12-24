import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { getService, listItems, listOwnCategoryNames, listReadings, listServices, type Vehicle } from "../src/db";
import { todayKL } from "../src/lib/dates";
import { putReceipt } from "../src/receipts";
import type { LineValues, ServiceFormValues, ServiceValues } from "../src/service-form";
import { type PhotoChoice, type RecordingDeps, recordService, reviseService, TWIN_WINDOW_MS } from "../src/service-recording";
import { makeUser, makeVehicle, seedPhotoUploads, seedServices } from "./helpers";

const TODAY = "2026-11-18";
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 0xff, 0xd9]);
const photo = (bytes: Uint8Array = JPEG, type = "image/jpeg", name = "receipt.jpg") => new File([bytes], name, { type });

/** Deps for one test, keeping what the module deferred so a test can see it ran. */
function deps(): RecordingDeps & { deferred: Promise<unknown>[] } {
  const deferred: Promise<unknown>[] = [];
  return {
    db: env.DB,
    bucket: env.RECEIPTS,
    defer: async (work) => {
      deferred.push(work);
      await work;
    },
    deferred,
  };
}

const BLANK_LINE: LineValues = {
  description: "",
  cost: "",
  item: "",
  brand: "",
  spec: "",
  position: "",
  warranty_until: "",
  category: "",
  new_category: "",
};

/** Form values as the service form would post them: the visit's fields and its lines. */
function form(service: Partial<ServiceValues>, lines: Partial<LineValues>[] = []): ServiceFormValues {
  return {
    service: { date: "", odometer_km: "", workshop: "", total: "", notes: "", no_km: "", ...service },
    lines: lines.map((l) => ({ ...BLANK_LINE, ...l })),
  };
}

const NO_PHOTO: PhotoChoice = { postedKey: null, remove: false, file: null };
const withFile = (file: File): PhotoChoice => ({ ...NO_PHOTO, file });
const withKey = (key: string, remove = false): PhotoChoice => ({ postedKey: key, remove, file: null });

const record = (userId: number, vehicle: Vehicle, values: ServiceFormValues, photoChoice = NO_PHOTO, d = deps()) =>
  recordService(d, userId, vehicle, values, photoChoice, TODAY);

/** Records a Service that must save, and returns its id. */
async function recorded(userId: number, vehicle: Vehicle, values: ServiceFormValues, photoChoice = NO_PHOTO) {
  const outcome = await record(userId, vehicle, values, photoChoice);
  if (outcome.kind !== "saved") throw new Error(`not saved: ${JSON.stringify(outcome)}`);
  return outcome.serviceId;
}

async function revise(userId: number, vehicle: Vehicle, serviceId: number, values: ServiceFormValues, photoChoice = NO_PHOTO) {
  const service = (await getService(env.DB, userId, serviceId))!;
  return reviseService(deps(), userId, { service, vehicle }, values, photoChoice, TODAY);
}

const storedKeys = async (userId: number) =>
  (await env.RECEIPTS.list({ prefix: `receipts/${userId}/` })).objects.map((o) => o.key);

async function owner() {
  const user = await makeUser();
  const car = await makeVehicle(user);
  return { user, car, items: await listItems(env.DB, user, car.id) };
}

describe("recording a Service", () => {
  it("saves the visit, its lines and an Odometer reading", async () => {
    const { user, car, items } = await owner();
    const [engineOil] = items;
    const id = await recorded(
      user,
      car,
      form({ date: "2026-03-14", odometer_km: "52,310", workshop: "Bengkel Ah Seng", total: "RM 1,234.5", notes: "Asked to check aircond" }, [
        { description: "Engine oil 5W-30", cost: "180", item: String(engineOil.id) },
        { description: "Labour" },
      ]),
    );
    const service = await getService(env.DB, user, id);
    expect(service).toMatchObject({
      vehicle_id: car.id,
      date: "2026-03-14",
      odometer_km: 52310,
      workshop: "Bengkel Ah Seng",
      total_sen: 123450,
      notes: "Asked to check aircond",
      receipt_key: null,
    });
    expect(service!.lines.map((l) => [l.description, l.cost_sen, l.service_item_id])).toEqual([
      ["Engine oil 5W-30", 18000, engineOil.id],
      ["Labour", null, null],
    ]);
    expect((await listReadings(env.DB, user, car.id)).map((r) => [r.date, r.km, r.source])).toEqual([
      ["2026-03-14", 52310, "service"],
    ]);
  });

  it("totals the line costs when the total is left blank", async () => {
    const { user, car } = await owner();
    const id = await recorded(
      user,
      car,
      form({ date: "2026-03-14", odometer_km: "50000" }, [
        { description: "Oil", cost: "120.50" },
        { description: "Filter", cost: "RM 25" },
      ]),
    );
    expect((await getService(env.DB, user, id))!.total_sen).toBe(14550);
  });

  it("accepts an old paper record from years back", async () => {
    const { user, car } = await owner();
    const id = await recorded(user, car, form({ date: "01/05/2019", odometer_km: "12000", total: "85" }));
    expect(await getService(env.DB, user, id)).toMatchObject({ date: "2019-05-01", total_sen: 8500 });
  });

  it("rejects bad amounts and a future date, saving nothing", async () => {
    const { user, car } = await owner();
    const outcome = await record(
      user,
      car,
      form({ date: "2099-01-01", odometer_km: "50000", total: "-5" }, [{ description: "Oil", cost: "abc" }]),
    );
    expect(outcome).toEqual({
      kind: "rejected",
      reason: "invalid",
      receiptKey: null,
      errors: {
        date: "The service date can't be in the future.",
        total: "Total must be an amount like 85 or RM 1,234.50.",
        "line.0.cost": "Oil: cost must be an amount like 85 or RM 1,234.50.",
      },
    });
    expect(await listServices(env.DB, user, car.id)).toEqual([]);
  });

  it("rejects over-long text, saving nothing, and takes text right at the limit", async () => {
    const { user, car } = await owner();
    const visit = (short: string, notes: string) =>
      form({ date: "2026-03-14", odometer_km: "50000", total: "85", workshop: short, notes }, [
        { description: short, brand: short, spec: short },
      ]);

    expect(await record(user, car, visit("x".repeat(201), "n".repeat(2001)))).toEqual({
      kind: "rejected",
      reason: "invalid",
      receiptKey: null,
      errors: {
        workshop: "Workshop: keep it to 200 characters.",
        notes: "Notes: keep them to 2000 characters.",
        "line.0.description": "Line 1: keep the work or part to 200 characters.",
        "line.0.brand": "Line 1: keep the brand to 200 characters.",
        "line.0.spec": "Line 1: keep the spec to 200 characters.",
      },
    });
    expect(await listServices(env.DB, user, car.id)).toEqual([]);

    await recorded(user, car, visit("x".repeat(200), "n".repeat(2000)));
  });

  it("is not found when a line resets another vehicle's Schedule item, saving nothing", async () => {
    const { items: alicesItems } = await owner();
    const { user: bob, car: bobsCar } = await owner();
    const outcome = await record(
      bob,
      bobsCar,
      form({ date: "2026-03-14", odometer_km: "1000", total: "1" }, [{ description: "Oil", item: String(alicesItems[0].id) }]),
    );
    expect(outcome).toEqual({ kind: "not_found" });
    expect(await listServices(env.DB, bob, bobsCar.id)).toEqual([]);
  });
});

describe("a Service whose km the owner doesn't know", () => {
  const backfill = { date: "2019-05-01", odometer_km: "", workshop: "Ah Seng", total: "85" };
  const line = [{ description: "Engine oil", cost: "70", brand: "Castrol" }];

  it("asks to confirm a blank km before saving", async () => {
    const { user, car } = await owner();
    expect(await record(user, car, form(backfill, line))).toEqual({
      kind: "rejected",
      reason: "confirm_km",
      errors: {},
      receiptKey: null,
    });
    expect(await listServices(env.DB, user, car.id)).toEqual([]);
  });

  it("reports other errors first, even with the km unconfirmed", async () => {
    const { user, car } = await owner();
    const outcome = await record(user, car, form({ ...backfill, total: "abc" }, line));
    expect(outcome).toMatchObject({ kind: "rejected", reason: "invalid" });
  });

  it("saves with no Odometer reading once the owner confirms there's no km", async () => {
    const { user, car } = await owner();
    const id = await recorded(user, car, form({ ...backfill, no_km: "1" }, line));
    const service = await getService(env.DB, user, id);
    expect(service).toMatchObject({ date: "2019-05-01", odometer_km: null, workshop: "Ah Seng", total_sen: 8500 });
    expect(service!.lines.map((l) => [l.description, l.part_brand])).toEqual([["Engine oil", "Castrol"]]);
    expect(await listReadings(env.DB, user, car.id)).toEqual([]);
  });

  it("ignores the confirmation when a km is typed, checking it as usual", async () => {
    const { user, car } = await owner();
    await recorded(user, car, form({ date: "2026-06-01", odometer_km: "49000", total: "1" }));
    const typo = await record(user, car, form({ date: "2026-07-01", odometer_km: "39000", total: "1", no_km: "1" }));
    expect(typo).toMatchObject({ kind: "rejected", reason: "odometer_conflict" });
    await recorded(user, car, form({ date: "2026-07-01", odometer_km: "50000", total: "1", no_km: "1" }));
    expect((await listReadings(env.DB, user, car.id)).map((r) => r.km)).toEqual([49000, 50000]);
  });
});

describe("an Odometer reading that doesn't fit", () => {
  async function carWithReadings() {
    const o = await owner();
    await recorded(o.user, o.car, form({ date: "2026-01-01", odometer_km: "40000", total: "100" }));
    await recorded(o.user, o.car, form({ date: "2026-06-01", odometer_km: "49000", total: "100" }));
    return o;
  }

  it("is accepted when backdated between its neighbours", async () => {
    const { user, car } = await carWithReadings();
    expect(await record(user, car, form({ date: "2026-03-01", odometer_km: "45000", total: "1" }))).toMatchObject({ kind: "saved" });
  });

  it("is refused when higher than a later reading, saving nothing", async () => {
    const { user, car } = await carWithReadings();
    expect(await record(user, car, form({ date: "2026-03-01", odometer_km: "50000", total: "95" }))).toEqual({
      kind: "rejected",
      reason: "odometer_conflict",
      errors: { odometer_km: "Odometer 50,000 km conflicts with 01/06/2026 reading of 49,000 km" },
      receiptKey: null,
    });
    expect(await listServices(env.DB, user, car.id)).toHaveLength(2);
    expect(await listReadings(env.DB, user, car.id)).toHaveLength(2);
  });

  it("is refused when lower than an earlier reading", async () => {
    const { user, car } = await carWithReadings();
    expect(await record(user, car, form({ date: "2026-07-01", odometer_km: "39000", total: "1" }))).toMatchObject({
      reason: "odometer_conflict",
      errors: { odometer_km: "Odometer 39,000 km conflicts with 01/06/2026 reading of 49,000 km" },
    });
  });
});

describe("the same new-Service form sent twice without a receipt", () => {
  const visit = () =>
    form({ date: "2026-03-14", odometer_km: "52000", total: "200" }, [
      { description: "Engine oil", cost: "150" },
      { description: "Labour", cost: "50" },
    ]);

  it("is the Service the first one saved, not a second one", async () => {
    const { user, car } = await owner();
    const id = await recorded(user, car, visit());
    expect(await record(user, car, visit())).toEqual({ kind: "duplicate", serviceId: id, vehicleId: car.id });
    expect(await listServices(env.DB, user, car.id)).toHaveLength(1);
  });

  it("saves a second Service when anything differs: a line, the km or the total", async () => {
    const { user, car } = await owner();
    await recorded(user, car, visit());
    const changed = [
      form({ date: "2026-03-14", odometer_km: "52000", total: "200" }, [{ description: "Engine oil", cost: "150" }, { description: "Labour", cost: "51" }]),
      form({ date: "2026-03-14", odometer_km: "52001", total: "200" }, visit().lines),
      form({ date: "2026-03-14", odometer_km: "52000", total: "201" }, visit().lines),
    ];
    for (const values of changed) expect(await record(user, car, values)).toMatchObject({ kind: "saved" });
    expect(await listServices(env.DB, user, car.id)).toHaveLength(4);
  });

  it("saves a second Service once the first is over a minute old", async () => {
    const { user, car } = await owner();
    const id = await recorded(user, car, visit());
    const old = new Date(Date.now() - TWIN_WINDOW_MS - 1000).toISOString();
    await env.DB.prepare("UPDATE services SET created_at = ? WHERE id = ?").bind(old, id).run();
    expect(await record(user, car, visit())).toMatchObject({ kind: "saved" });
    expect(await listServices(env.DB, user, car.id)).toHaveLength(2);
  });

  it("isn't matched against another vehicle's Service", async () => {
    const { user, car } = await owner();
    const other = await makeVehicle(user, "car", "Axia");
    await recorded(user, car, visit());
    expect(await record(user, other, visit())).toMatchObject({ kind: "saved" });
  });
});

describe("an Owner at a limit on new Services", () => {
  const DAY_FULL = "You can record at most 30 services a day. Try again tomorrow.";
  const VEHICLE_FULL = "A vehicle can have at most 500 services. Delete one you no longer need first.";
  const LONG_AGO = "2026-01-05T04:00:00.000Z";
  const visit = (km = "52000") => form({ date: "2026-03-14", odometer_km: km, total: "200" }, [{ description: "Engine oil", cost: "200" }]);
  const refused = (message: string, receiptKey: string | null = null) => ({
    kind: "rejected",
    reason: "services_full",
    errors: { services: message },
    receiptKey,
  });
  /** The first moment of today in Malaysia. */
  const dayStart = () => new Date(`${todayKL()}T00:00:00+08:00`).getTime();

  it("can record 30 a day across all their vehicles, and the 31st stores neither a Service nor its photo", async () => {
    const { user, car } = await owner();
    const other = await makeVehicle(user, "car", "Axia");
    await seedServices(other.id, 29, new Date().toISOString());
    await recorded(user, car, visit());

    expect(await record(user, car, visit("52001"), withFile(photo()))).toEqual(refused(DAY_FULL));
    expect(await listServices(env.DB, user, car.id)).toHaveLength(1);
    expect(await storedKeys(user)).toEqual([]);
  });

  it("can record again on the next Malaysia date", async () => {
    const { user, car } = await owner();
    await seedServices(car.id, 30, new Date(dayStart()).toISOString());
    expect(await record(user, car, visit())).toEqual(refused(DAY_FULL));
    await env.DB.prepare("UPDATE services SET created_at = ? WHERE vehicle_id = ?")
      .bind(new Date(dayStart() - 1).toISOString(), car.id)
      .run();
    expect(await record(user, car, visit())).toMatchObject({ kind: "saved" });
  });

  it("can have 500 on a vehicle, and still record on another", async () => {
    const { user, car } = await owner();
    const other = await makeVehicle(user, "car", "Axia");
    await seedServices(car.id, 499, LONG_AGO);
    await recorded(user, car, visit());

    expect(await record(user, car, visit("52001"), withFile(photo()))).toEqual(refused(VEHICLE_FULL));
    expect(await listServices(env.DB, user, car.id)).toHaveLength(500);
    expect(await storedKeys(user)).toEqual([]);
    expect(await record(user, other, visit())).toMatchObject({ kind: "saved" });
  });

  it("doesn't hold up another Owner", async () => {
    const { car } = await owner();
    await seedServices(car.id, 30, new Date().toISOString());
    const someoneElse = await owner();
    expect(await record(someoneElse.user, someoneElse.car, visit())).toMatchObject({ kind: "saved" });
  });

  it("keeps an already uploaded photo on the form, along with the form's other errors", async () => {
    const { user, car } = await owner();
    await seedServices(car.id, 30, new Date().toISOString());
    const key = await putReceipt(env.RECEIPTS, user, photo());
    expect(await record(user, car, visit(), withKey(key))).toEqual(refused(DAY_FULL, key));
    expect(await storedKeys(user)).toEqual([key]);
    expect(await record(user, car, form({ odometer_km: "52000", total: "1" }))).toMatchObject({
      reason: "services_full",
      errors: { services: DAY_FULL, date: "Enter the service date." },
    });
  });

  it("still gets the saved Service when the form that reached the limit is sent twice", async () => {
    const { user, car } = await owner();
    await seedServices(car.id, 29, new Date().toISOString());
    const id = await recorded(user, car, visit());
    expect(await record(user, car, visit())).toEqual({ kind: "duplicate", serviceId: id, vehicleId: car.id });
  });

  it("can't pass it by saving several at once, and a refused one leaves nothing behind", async () => {
    const { user, car } = await owner();
    await seedServices(car.id, 29, new Date().toISOString());
    const named = (n: number) =>
      form({ date: "2026-03-14", odometer_km: "52000", total: String(n) }, [
        { description: `Part ${n}`, category: "__new__", new_category: `Own ${n}` },
      ]);
    const outcomes = await Promise.all([1, 2, 3].map((n) => record(user, car, named(n), withFile(photo()))));
    expect(outcomes.map((o) => o.kind).sort()).toEqual(["rejected", "rejected", "saved"]);
    for (const o of outcomes) if (o.kind === "rejected") expect(o).toEqual(refused(DAY_FULL));

    const saved = outcomes.find((o) => o.kind === "saved")!;
    const service = (await getService(env.DB, user, saved.serviceId))!;
    expect(service.lines).toHaveLength(1);
    expect(await storedKeys(user)).toEqual([service.receipt_key]);
    expect(await listReadings(env.DB, user, car.id)).toHaveLength(1);
    expect(await listOwnCategoryNames(env.DB, user)).toHaveLength(1);
  });

  it("gives a double tap on the last one the saved Service, not a refusal", async () => {
    const { user, car } = await owner();
    await seedServices(car.id, 29, new Date().toISOString());
    const outcomes = await Promise.all([1, 2].map(() => record(user, car, visit(), withFile(photo()))));
    expect(outcomes.map((o) => o.kind).sort()).toEqual(["duplicate", "saved"]);
    const saved = outcomes.find((o) => o.kind === "saved")!;
    expect(outcomes.find((o) => o.kind === "duplicate")).toMatchObject({ serviceId: saved.serviceId });
    expect(await storedKeys(user)).toContain((await getService(env.DB, user, saved.serviceId))!.receipt_key);
  });

  it("puts the earlier photo back on the form when a replacement loses the last place", async () => {
    const { user, car } = await owner();
    await seedServices(car.id, 29, new Date().toISOString());
    const keys = [await putReceipt(env.RECEIPTS, user, photo()), await putReceipt(env.RECEIPTS, user, photo())];
    const outcomes = await Promise.all(
      keys.map((key, n) => record(user, car, visit(String(52000 + n)), { postedKey: key, remove: false, file: photo() })),
    );
    const loser = outcomes.findIndex((o) => o.kind === "rejected");
    expect(outcomes[1 - loser].kind).toBe("saved");
    expect(outcomes[loser]).toEqual(refused(DAY_FULL, keys[loser]));
    expect(await storedKeys(user)).toContain(keys[loser]);
  });

  it("keeps the photo of the last one when it was saved but the database's reply was lost", async () => {
    const { user, car } = await owner();
    await seedServices(car.id, 29, new Date().toISOString());
    const lossy = new Proxy(env.DB, {
      get(db, name) {
        if (name === "batch") {
          return async (statements: D1PreparedStatement[]) => {
            await db.batch(statements);
            throw new Error("connection lost");
          };
        }
        const value = Reflect.get(db, name);
        return typeof value === "function" ? value.bind(db) : value;
      },
    });
    await expect(record(user, car, visit(), withFile(photo()), { ...deps(), db: lossy })).rejects.toThrow("connection lost");
    const [saved] = (await listServices(env.DB, user, car.id)).filter((s) => s.date === "2026-03-14");
    expect(await storedKeys(user)).toEqual([(await getService(env.DB, user, saved.id))!.receipt_key]);
  });

  it("can still edit a Service and replace its photo", async () => {
    const { user, car } = await owner();
    const id = await recorded(user, car, visit(), withFile(photo()));
    await seedServices(car.id, 499, new Date().toISOString());
    expect(await revise(user, car, id, visit("52001"), withFile(photo()))).toEqual({ kind: "saved", serviceId: id });
  });
});

describe("a receipt photo on a new Service", () => {
  it("is stored under the Owner's prefix and saved with the Service, then the orphan sweep runs", async () => {
    const { user, car } = await owner();
    const d = deps();
    const outcome = await record(user, car, form({ date: "2026-03-14", odometer_km: "52000", total: "150" }), withFile(photo()), d);
    expect(outcome.kind).toBe("saved");
    const key = (await getService(env.DB, user, (outcome as { serviceId: number }).serviceId))!.receipt_key!;
    expect(key).toMatch(new RegExp(`^receipts/${user}/[0-9a-f-]{36}\\.jpg$`));
    expect(await storedKeys(user)).toEqual([key]);
    expect(d.deferred).toHaveLength(1);
  });

  it("is refused when too large, or not JPEG, PNG or WebP, storing nothing", async () => {
    const { user, car } = await owner();
    const visit = form({ date: "2026-03-14", odometer_km: "52000", total: "150" });
    expect(await record(user, car, visit, withFile(photo(new Uint8Array(2 * 1024 * 1024 + 1))))).toEqual({
      kind: "rejected",
      reason: "photo_too_large",
      errors: { photo: "Photo too large" },
      receiptKey: null,
    });
    const pdf = photo(new Uint8Array([0x25, 0x50, 0x44, 0x46]), "application/pdf", "receipt.pdf");
    expect(await record(user, car, visit, withFile(pdf))).toMatchObject({ reason: "photo_wrong_type" });
    expect(await storedKeys(user)).toEqual([]);
    expect(await listServices(env.DB, user, car.id)).toEqual([]);
  });

  it("reports a photo problem alongside the form's other errors", async () => {
    const { user, car } = await owner();
    const pdf = photo(new Uint8Array([1]), "application/pdf", "r.pdf");
    const outcome = await record(user, car, form({ date: "2026-03-14", odometer_km: "52000", total: "abc" }), withFile(pdf));
    expect(outcome).toMatchObject({
      reason: "photo_wrong_type",
      errors: { photo: "Unsupported image", total: "Total must be an amount like 85 or RM 1,234.50." },
    });
  });

  it("stays stored through a rejected save, and is saved with the fixed form", async () => {
    const { user, car } = await owner();
    const first = await record(user, car, form({ date: "2026-03-14", odometer_km: "", total: "150" }), withFile(photo()));
    const [key] = await storedKeys(user);
    expect(first).toEqual({ kind: "rejected", reason: "confirm_km", errors: {}, receiptKey: key });

    const id = await recorded(user, car, form({ date: "2026-03-14", odometer_km: "", no_km: "1", total: "150" }), withKey(key));
    expect(await getService(env.DB, user, id)).toMatchObject({ receipt_key: key, odometer_km: null });
  });

  it("is not found when the posted key is another Owner's photo", async () => {
    const { user: alice, car: alicesCar } = await owner();
    await recorded(alice, alicesCar, form({ date: "2026-03-14", odometer_km: "52000", total: "150" }), withFile(photo()));
    const [alicesKey] = await storedKeys(alice);
    const { user: bob, car: bobsCar } = await owner();
    expect(await record(bob, bobsCar, form({ date: "2026-03-14", odometer_km: "52000", total: "150" }), withKey(alicesKey))).toEqual({
      kind: "not_found",
    });
    expect(await listServices(env.DB, bob, bobsCar.id)).toEqual([]);
  });

  it("sent again once saved is the Service that has it, not a second one", async () => {
    const { user, car } = await owner();
    const key = await putReceipt(env.RECEIPTS, user, photo());
    const visit = form({ date: "2026-03-14", odometer_km: "52000", total: "150" });
    const id = await recorded(user, car, visit, withKey(key));
    expect(await record(user, car, visit, withKey(key))).toEqual({ kind: "duplicate", serviceId: id, vehicleId: car.id });
    expect(await listServices(env.DB, user, car.id)).toHaveLength(1);
  });

  it("asks for the photo again when a posted upload has expired", async () => {
    const { user, car } = await owner();
    const gone = `receipts/${user}/00000000-0000-0000-0000-000000000000.jpg`;
    expect(await record(user, car, form({ date: "2026-03-14", odometer_km: "52000", total: "150" }), withKey(gone))).toEqual({
      kind: "rejected",
      reason: "photo_expired",
      errors: { photo: "The attached photo has expired. Please attach it again." },
      receiptKey: null,
    });
    expect(await listServices(env.DB, user, car.id)).toEqual([]);
  });
});

describe("an Owner at the day's limit on photo uploads", () => {
  const visit = form({ date: "2026-03-14", odometer_km: "52000", total: "150" });
  const TOO_MANY = "You've attached a lot of photos today. Try again tomorrow.";

  it("can store 60 a day, rejected forms included, and the 61st isn't stored", async () => {
    const { user, car } = await owner();
    await seedPhotoUploads(user, TODAY, 59);
    const invalid = form({ date: "2099-01-01", odometer_km: "52000", total: "150" });
    expect(await record(user, car, invalid, withFile(photo()))).toMatchObject({ kind: "rejected", reason: "invalid" });
    const [key] = await storedKeys(user);

    const outcome = await record(user, car, invalid, withFile(photo()));
    expect(outcome).toEqual({
      kind: "rejected",
      reason: "photo_limit",
      receiptKey: null,
      errors: { photo: TOO_MANY, date: "The service date can't be in the future." },
    });
    expect(await storedKeys(user)).toEqual([key]);
  });

  it("can still save with a photo already uploaded, or with none", async () => {
    const { user, car } = await owner();
    const invalid = form({ date: "2099-01-01", odometer_km: "52000", total: "150" });
    await seedPhotoUploads(user, TODAY, 59);
    const rejected = await record(user, car, invalid, withFile(photo()));
    const [key] = await storedKeys(user);
    expect(rejected).toMatchObject({ kind: "rejected", receiptKey: key });

    const id = await recorded(user, car, visit, withKey(key));
    expect((await getService(env.DB, user, id))!.receipt_key).toBe(key);
    expect(await storedKeys(user)).toEqual([key]);
    await recorded(user, car, form({ date: "2026-03-15", odometer_km: "52100", total: "20" }));
  });

  it("keeps a Service's current photo on the form when its replacement is refused", async () => {
    const { user, car } = await owner();
    const id = await recorded(user, car, visit, withFile(photo()));
    const [key] = await storedKeys(user);
    await env.DB.prepare("UPDATE photo_uploads SET count = 60 WHERE user_id = ?").bind(user).run();

    const outcome = await revise(user, car, id, visit, { postedKey: key, remove: false, file: photo() });
    expect(outcome).toEqual({ kind: "rejected", reason: "photo_limit", receiptKey: key, errors: { photo: TOO_MANY } });
    expect(await storedKeys(user)).toEqual([key]);
  });

  it("can't pass it by uploading several at once", async () => {
    const { user, car } = await owner();
    await seedPhotoUploads(user, TODAY, 58);
    const invalid = form({ date: "2099-01-01", odometer_km: "52000", total: "150" });
    await Promise.all(Array.from({ length: 5 }, () => record(user, car, invalid, withFile(photo()))));
    expect(await storedKeys(user)).toHaveLength(2);
  });

  it("can upload again the next day, and doesn't hold up another Owner", async () => {
    const { user, car } = await owner();
    await seedPhotoUploads(user, "2026-11-17", 60);
    await recorded(user, car, visit, withFile(photo()));

    const full = await owner();
    await seedPhotoUploads(full.user, TODAY, 60);
    const other = await owner();
    await recorded(other.user, other.car, visit, withFile(photo()));
  });
});

describe("revising a Service", () => {
  async function serviceWithLines() {
    const o = await owner();
    const id = await recorded(
      o.user,
      o.car,
      form({ date: "2026-03-14", odometer_km: "52000", workshop: "Ah Seng", total: "200" }, [
        { description: "Engine oil", cost: "150", item: String(o.items[0].id) },
        { description: "Labour", cost: "50" },
      ]),
    );
    return { ...o, id };
  }

  it("replaces its lines and moves its reading", async () => {
    const { user, car, id, items } = await serviceWithLines();
    const outcome = await revise(
      user,
      car,
      id,
      form({ date: "2026-03-15", odometer_km: "52100", workshop: "Ah Seng" }, [{ cost: "160", item: String(items[1].id) }]),
    );
    expect(outcome).toEqual({ kind: "saved", serviceId: id });
    const service = await getService(env.DB, user, id);
    expect(service).toMatchObject({ date: "2026-03-15", odometer_km: 52100, total_sen: 16000 });
    expect(service!.lines.map((l) => [l.description, l.cost_sen, l.service_item_id])).toEqual([["Oil filter", 16000, items[1].id]]);
    expect((await listReadings(env.DB, user, car.id)).map((r) => [r.date, r.km])).toEqual([["2026-03-15", 52100]]);
  });

  it("doesn't count the Service's own reading against it", async () => {
    const { user, car, id } = await serviceWithLines();
    await recorded(user, car, form({ date: "2026-01-01", odometer_km: "40000", total: "1" }));
    expect(await revise(user, car, id, form({ date: "2026-03-14", odometer_km: "52500", total: "200" }))).toMatchObject({
      kind: "saved",
    });
    expect((await listReadings(env.DB, user, car.id)).map((r) => r.km)).toEqual([40000, 52500]);
  });

  it("asks to confirm a cleared km, then removes the reading", async () => {
    const { user, car, id } = await serviceWithLines();
    const cleared = { date: "2026-03-14", odometer_km: "", total: "100" };
    expect(await revise(user, car, id, form(cleared))).toMatchObject({ kind: "rejected", reason: "confirm_km" });
    expect(await getService(env.DB, user, id)).toMatchObject({ odometer_km: 52000 });

    expect(await revise(user, car, id, form({ ...cleared, no_km: "1" }))).toMatchObject({ kind: "saved" });
    expect(await getService(env.DB, user, id)).toMatchObject({ odometer_km: null });
    expect(await listReadings(env.DB, user, car.id)).toEqual([]);
  });

  it("saves a km-less Service straight through, still with no km", async () => {
    const { user, car } = await owner();
    const id = await recorded(user, car, form({ date: "2019-05-01", total: "85", no_km: "1" }));
    expect(await revise(user, car, id, form({ date: "2019-05-01", total: "85", workshop: "Bengkel Ah Seng", no_km: "1" }))).toMatchObject({
      kind: "saved",
    });
    expect(await getService(env.DB, user, id)).toMatchObject({ workshop: "Bengkel Ah Seng", odometer_km: null });
  });

  it("creates the reading when a km is added, after the usual conflict check", async () => {
    const { user, car } = await owner();
    await recorded(user, car, form({ date: "2026-06-01", odometer_km: "49000", total: "1" }));
    const id = await recorded(user, car, form({ date: "2026-03-14", total: "85", no_km: "1" }));

    const typo = await revise(user, car, id, form({ date: "2026-03-14", odometer_km: "50000", total: "85", no_km: "1" }));
    expect(typo).toMatchObject({ kind: "rejected", reason: "odometer_conflict" });
    expect(await listReadings(env.DB, user, car.id)).toHaveLength(1);

    await revise(user, car, id, form({ date: "2026-03-14", odometer_km: "45000", total: "85", no_km: "1" }));
    expect((await listReadings(env.DB, user, car.id)).map((r) => [r.date, r.km, r.service_id])).toEqual([
      ["2026-03-14", 45000, id],
      ["2026-06-01", 49000, expect.any(Number)],
    ]);
  });

  it("is not found when a line resets another vehicle's Schedule item, changing nothing", async () => {
    const { items: alicesItems } = await owner();
    const { user, car, id } = await serviceWithLines();
    const before = await getService(env.DB, user, id);
    const outcome = await revise(
      user,
      car,
      id,
      form({ date: "2026-03-14", odometer_km: "52000", total: "9" }, [{ description: "Oil", item: String(alicesItems[0].id) }]),
    );
    expect(outcome).toEqual({ kind: "not_found" });
    expect(await getService(env.DB, user, id)).toEqual(before);
  });
});

describe("the receipt photo on a revised Service", () => {
  async function serviceWithPhoto() {
    const o = await owner();
    const id = await recorded(o.user, o.car, form({ date: "2026-03-14", odometer_km: "52000", total: "150" }), withFile(photo()));
    const key = (await getService(env.DB, o.user, id))!.receipt_key!;
    return { ...o, id, key };
  }
  const visit = form({ date: "2026-03-14", odometer_km: "52000", total: "160" });

  it("is kept when the edit doesn't touch it", async () => {
    const { user, car, id, key } = await serviceWithPhoto();
    expect(await revise(user, car, id, visit, withKey(key))).toMatchObject({ kind: "saved" });
    expect((await getService(env.DB, user, id))!.receipt_key).toBe(key);
    expect(await storedKeys(user)).toEqual([key]);
  });

  it("is replaced by a new one, deleting the old", async () => {
    const { user, car, id, key } = await serviceWithPhoto();
    const png = photo(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), "image/png", "r.png");
    expect(await revise(user, car, id, visit, { postedKey: key, remove: false, file: png })).toMatchObject({ kind: "saved" });
    const newKey = (await getService(env.DB, user, id))!.receipt_key!;
    expect(newKey).toMatch(/\.png$/);
    expect(await storedKeys(user)).toEqual([newKey]);
  });

  it("is removed and deleted when asked", async () => {
    const { user, car, id, key } = await serviceWithPhoto();
    expect(await revise(user, car, id, visit, withKey(key, true))).toMatchObject({ kind: "saved" });
    expect((await getService(env.DB, user, id))!.receipt_key).toBeNull();
    expect(await storedKeys(user)).toEqual([]);
  });
});
