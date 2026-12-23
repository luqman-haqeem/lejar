import { env } from "cloudflare:workers";
import { unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import {
  addReading,
  createService,
  createVehicle,
  type LineInput,
  listItems,
  archiveVehicle,
  setBaselines,
  setVehiclePhoto,
  type VehicleDetails,
} from "../src/db";
import { createApp } from "../src/index";
import type { ExportData } from "../src/data-export";
import { makeUser, sessionHeaders } from "./helpers";
import { type ExportedTable, exportedTables } from "./owned-tables";

// Data export (issue #40): Download my data on Profile gives a ZIP of everything the Owner entered.

const app = createApp({ now: () => new Date("2026-11-18T02:00:00Z") });
const get = async (path: string, userId: number) => app.request(path, { headers: await sessionHeaders(userId) }, env);

/** Downloads the Owner's export and unzips it. */
async function download(userId: number) {
  const res = await get("/data-export", userId);
  expect(res.status).toBe(200);
  const files = unzipSync(new Uint8Array(await res.arrayBuffer()));
  const data = JSON.parse(new TextDecoder().decode(files["data.json"]));
  return { res, files, data };
}

const RECEIPT = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 0xff, 0xd9]);
const BIKE_PHOTO = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7, 7]);

/** Stores a photo in R2 under the Owner's prefix and returns its key. */
async function putPhoto(prefix: "receipts" | "vehicle-photos", userId: number, bytes: Uint8Array, ext = "jpg") {
  const key = `${prefix}/${userId}/${crypto.randomUUID()}.${ext}`;
  await env.RECEIPTS.put(key, bytes);
  return key;
}

const details = (d: Partial<VehicleDetails> & Pick<VehicleDetails, "type" | "name">): VehicleDetails => ({
  plate: "",
  make: "",
  model: "",
  year: null,
  roadtax_expiry: null,
  insurance_expiry: null,
  insurer: "",
  ...d,
});

const line = (l: Partial<LineInput> & Pick<LineInput, "description">): LineInput => ({
  cost_sen: null,
  service_item_id: null,
  part_brand: null,
  part_spec: null,
  part_position: null,
  warranty_until: null,
  category: null,
  ...l,
});

/**
 * An Owner with a Myvi (Renewals, two Baselines, a Service with a receipt, Part details and an own
 * Category, a Service without km, a manual reading) and an archived Kriss with a Vehicle photo.
 */
async function ownerWithHistory() {
  const user = await makeUser();
  const myvi = await createVehicle(
    env.DB,
    user,
    details({
      type: "car",
      name: "Myvi",
      plate: "WXY 1234",
      make: "Perodua",
      model: "Myvi 1.5 AV",
      year: 2019,
      roadtax_expiry: "2027-03-01",
      insurance_expiry: "2027-02-15",
      insurer: "Etiqa",
    }),
  );
  const items = await listItems(env.DB, user, myvi);
  const item = (name: string) => items.find((i) => i.name === name)!.id;
  await setBaselines(env.DB, myvi, [item("Engine oil")], "2026-01-10", 40000);
  await setBaselines(env.DB, myvi, [item("Spark plugs")], null, 30000);
  const receipt = await putPhoto("receipts", user, RECEIPT);
  await createService(env.DB, user, myvi, {
    date: "2026-03-14",
    odometer_km: 52000,
    workshop: "Ah Seng",
    total_sen: 2455050,
    notes: "Check brakes next time",
    receipt_key: receipt,
    lines: [
      line({ description: "Minyak hitam 4L", cost_sen: 18000, service_item_id: item("Engine oil"), category: "Engine" }),
      line({
        description: "Brake pads",
        cost_sen: 6550,
        category: "Brakes",
        part_brand: "Bendix",
        part_spec: "DB1234",
        part_position: "Front",
        warranty_until: "2027-03-14",
      }),
      line({ description: "Dashcam fitting", category: "Dashcam" }),
    ],
    new_categories: ["Dashcam"],
  });
  await createService(env.DB, user, myvi, {
    date: "2026-06-01",
    odometer_km: null,
    workshop: "",
    total_sen: 3000,
    notes: "",
    receipt_key: null,
    lines: [],
    new_categories: [],
  });
  await addReading(env.DB, user, myvi, "2026-08-01", 54321);

  const kriss = await createVehicle(env.DB, user, details({ type: "motorbike", name: "Kriss" }));
  const photo = await putPhoto("vehicle-photos", user, BIKE_PHOTO, "png");
  await setVehiclePhoto(env.DB, user, kriss, photo);
  await archiveVehicle(env.DB, user, kriss);
  return { user, receipt, photo };
}

const fileName = (key: string) => key.split("/").at(-1);

describe("Your data on Profile", () => {
  it("offers Download my data", async () => {
    const user = await makeUser();
    const html = await (await get("/profile", user)).text();
    expect(html).toMatch(/<h2>Your data<\/h2>/);
    expect(html).toMatch(/<a[^>]*href="\/data-export"[^>]*>Download my data<\/a>/);
  });
});

describe("Data export", () => {
  it("is a ZIP with a dated filename holding data.json", async () => {
    const user = await makeUser();
    const { res, data } = await download(user);
    expect(res.headers.get("content-type")).toBe("application/zip");
    expect(res.headers.get("content-disposition")).toBe('attachment; filename="lejar-data-2026-11-18.zip"');
    expect(data).toEqual({ format_version: 1, exported_at: "2026-11-18T02:00:00.000Z", categories: [], vehicles: [] });
  });

  it("holds every vehicle, archived too, shaped like the domain", async () => {
    const { user, receipt, photo } = await ownerWithHistory();
    const { data } = await download(user);
    expect(data.categories).toEqual(["Dashcam"]);
    const [myvi, kriss] = data.vehicles;
    expect(myvi).toEqual({
      name: "Myvi",
      type: "car",
      plate: "WXY 1234",
      make: "Perodua",
      model: "Myvi 1.5 AV",
      year: 2019,
      insurer: "Etiqa",
      archived: false,
      photo: null,
      renewals: [
        { name: "Road tax", expires: "2027-03-01" },
        { name: "Insurance", expires: "2027-02-15" },
      ],
      schedule: [
        { name: "Engine oil", every_km: "10,000 km", every_months: 6, baseline: { date: "2026-01-10", km: "40,000 km" } },
        { name: "Oil filter", every_km: "10,000 km", every_months: 6, baseline: null },
        { name: "Air filter", every_km: "40,000 km", every_months: 24, baseline: null },
        { name: "Cabin filter", every_km: "20,000 km", every_months: 12, baseline: null },
        { name: "ATF/CVT fluid", every_km: "40,000 km", every_months: 24, baseline: null },
        { name: "Spark plugs", every_km: "100,000 km", every_months: 60, baseline: { date: null, km: "30,000 km" } },
        { name: "Brake fluid", every_km: "40,000 km", every_months: 24, baseline: null },
        { name: "Coolant", every_km: "40,000 km", every_months: 24, baseline: null },
      ],
      services: [
        {
          date: "2026-03-14",
          km: "52,000 km",
          workshop: "Ah Seng",
          total: "RM 24,550.50",
          notes: "Check brakes next time",
          receipt: `photos/receipts/${fileName(receipt)}`,
          lines: [
            { description: "Minyak hitam 4L", cost: "RM 180.00", category: "Engine", schedule_item: "Engine oil", part: null },
            {
              description: "Brake pads",
              cost: "RM 65.50",
              category: "Brakes",
              schedule_item: null,
              part: { brand: "Bendix", spec: "DB1234", position: "Front", warranty_until: "2027-03-14" },
            },
            { description: "Dashcam fitting", cost: null, category: "Dashcam", schedule_item: null, part: null },
          ],
        },
        { date: "2026-06-01", km: null, workshop: "", total: "RM 30.00", notes: "", receipt: null, lines: [] },
      ],
      odometer_readings: [
        { date: "2026-03-14", km: "52,000 km", source: "service" },
        { date: "2026-08-01", km: "54,321 km", source: "manual" },
      ],
    });
    expect(kriss).toMatchObject({
      name: "Kriss",
      type: "motorbike",
      archived: true,
      photo: `photos/vehicles/${fileName(photo)}`,
      renewals: [],
      services: [],
      odometer_readings: [],
    });
    expect(kriss.schedule.map((i: { name: string }) => i.name)).toEqual([
      "Engine oil",
      "Oil filter",
      "Spark plug",
      "Air filter",
      "Drive chain",
      "Chain & sprocket",
      "Drive belt",
      "Final drive oil",
      "Brake fluid",
      "Coolant",
    ]);
  });

  it("carries every table the owned-tables list marks exported", async () => {
    // Where each exported table's rows land in data.json. A table marked exported needs an entry here
    // (the type says so), and the Owner's rows in it must show.
    const inExport: Record<ExportedTable, (d: ExportData) => unknown[]> = {
      vehicles: (d) => d.vehicles,
      service_items: (d) => d.vehicles.flatMap((v) => v.schedule),
      services: (d) => d.vehicles.flatMap((v) => v.services),
      service_lines: (d) => d.vehicles.flatMap((v) => v.services.flatMap((s) => s.lines)),
      odometer_readings: (d) => d.vehicles.flatMap((v) => v.odometer_readings),
      categories: (d) => d.categories,
    };
    expect(Object.keys(inExport).sort()).toEqual([...exportedTables].sort());

    const { user } = await ownerWithHistory();
    const { data } = await download(user);
    for (const table of exportedTables) expect(inExport[table](data), table).not.toEqual([]);
  });

  it("holds every photo data.json refers to, with its original bytes", async () => {
    const { user, receipt, photo } = await ownerWithHistory();
    const { files, data } = await download(user);
    expect(data.vehicles[0].services[0].receipt).toBe(`photos/receipts/${fileName(receipt)}`);
    expect(files[`photos/receipts/${fileName(receipt)}`]).toEqual(RECEIPT);
    expect(files[`photos/vehicles/${fileName(photo)}`]).toEqual(BIKE_PHOTO);
    expect(Object.keys(files).sort()).toEqual(
      ["data.json", `photos/receipts/${fileName(receipt)}`, `photos/vehicles/${fileName(photo)}`].sort(),
    );
  });

  it("never holds another Owner's data", async () => {
    const { user } = await ownerWithHistory();
    const other = await makeUser();
    const { files, data } = await download(other);
    expect(data.vehicles).toEqual([]);
    expect(data.categories).toEqual([]);
    expect(Object.keys(files)).toEqual(["data.json"]);
    expect((await download(user)).data.vehicles).toHaveLength(2);
  });

  it("is streamed, never held whole: no chunk is as big as the photos together", async () => {
    const user = await makeUser();
    const car = await createVehicle(env.DB, user, details({ type: "car", name: "Myvi" }));
    const big = new Uint8Array(300 * 1024).fill(7);
    for (const date of ["2026-01-01", "2026-02-01", "2026-03-01"]) {
      const receipt_key = await putPhoto("receipts", user, big);
      await createService(env.DB, user, car, {
        date,
        odometer_km: null,
        workshop: "",
        total_sen: 100,
        notes: "",
        receipt_key,
        lines: [],
        new_categories: [],
      });
    }
    const res = await get("/data-export", user);
    expect(res.headers.get("content-length")).toBeNull();
    const sizes: number[] = [];
    for await (const chunk of res.body!) sizes.push(chunk.byteLength);
    expect(sizes.reduce((a, b) => a + b, 0)).toBeGreaterThan(3 * big.byteLength);
    expect(Math.max(...sizes)).toBeLessThan(2 * big.byteLength);
  });

  it("writes a photo gone from storage as null, so every path it names is in the ZIP", async () => {
    const { user, receipt } = await ownerWithHistory();
    await env.RECEIPTS.delete(receipt);
    const { files, data } = await download(user);
    expect(data.vehicles[0].services[0].receipt).toBeNull();
    expect(Object.keys(files).filter((f) => f.startsWith("photos/receipts/"))).toEqual([]);
  });
});
