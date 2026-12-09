import { Zip, ZipPassThrough } from "fflate";
import type { Reading, Service, ServiceItem, ServiceLine, Vehicle } from "./db";
import { fmtKm } from "./lib/km";
import { fmtRM } from "./lib/money";

// Data export (GLOSSARY.md): a ZIP of everything an Owner entered, streamed so memory use doesn't grow
// with the number of photos. data.json is shaped like the domain rather than the tables, with amounts and
// km written as the app shows them; photos sit under photos/receipts/ and photos/vehicles/. Usage
// analytics and internal bookkeeping (scan usage, reminder marks, devices and runs) are left out.

const RECEIPTS_DIR = "photos/receipts/";
const VEHICLES_DIR = "photos/vehicles/";

type ExportLine = {
  description: string;
  cost: string | null;
  category: string | null;
  /** The Schedule item the line reset, by name. */
  schedule_item: string | null;
  part: { brand: string | null; spec: string | null; position: string | null; warranty_until: string | null } | null;
};

type ExportService = {
  date: string;
  km: string | null;
  workshop: string;
  total: string;
  notes: string;
  /** The receipt photo's path inside the ZIP. */
  receipt: string | null;
  lines: ExportLine[];
};

type ExportVehicle = {
  name: string;
  type: Vehicle["type"];
  plate: string;
  make: string;
  model: string;
  year: number | null;
  insurer: string;
  archived: boolean;
  /** The Vehicle photo's path inside the ZIP. */
  photo: string | null;
  renewals: { name: "Road tax" | "Insurance"; expires: string }[];
  schedule: {
    name: string;
    every_km: string | null;
    every_months: number | null;
    baseline: { date: string | null; km: string | null } | null;
  }[];
  services: ExportService[];
  odometer_readings: { date: string; km: string; source: Reading["source"] }[];
};

/** What data.json holds. */
export type ExportData = {
  format_version: 1;
  exported_at: string;
  /** The Owner's own Categories, by name. */
  categories: string[];
  /** Every vehicle, active ones first, archived ones too. */
  vehicles: ExportVehicle[];
};

const kmOrNull = (km: number | null) => (km === null ? null : fmtKm(km));
const fileName = (key: string) => key.slice(key.lastIndexOf("/") + 1);

/** Groups rows by a key, keeping their order. */
function groupBy<T>(rows: T[], key: (row: T) => number): Map<number, T[]> {
  const groups = new Map<number, T[]>();
  for (const row of rows) {
    const list = groups.get(key(row));
    if (list) list.push(row);
    else groups.set(key(row), [row]);
  }
  return groups;
}

/** Every row the export needs, all scoped to the Owner, in one round trip. */
async function readOwnerRows(db: D1Database, userId: number) {
  const own = "vehicle_id IN (SELECT id FROM vehicles WHERE user_id = ?1)";
  const [vehicles, items, services, lines, readings, categories] = await db.batch<unknown>([
    db.prepare("SELECT * FROM vehicles WHERE user_id = ?1 ORDER BY archived, name COLLATE NOCASE, id").bind(userId),
    db.prepare(`SELECT * FROM service_items WHERE ${own} ORDER BY sort, id`).bind(userId),
    db.prepare(`SELECT * FROM services WHERE ${own} ORDER BY date, odometer_km IS NULL, odometer_km, id`).bind(userId),
    db
      .prepare(
        `SELECT l.* FROM service_lines l JOIN services s ON s.id = l.service_id
         WHERE s.${own} ORDER BY l.service_id, l.sort, l.id`,
      )
      .bind(userId),
    db.prepare(`SELECT * FROM odometer_readings WHERE ${own} ORDER BY date, km, id`).bind(userId),
    db.prepare("SELECT name FROM categories WHERE user_id = ?1 ORDER BY name COLLATE NOCASE, id").bind(userId),
  ]);
  return {
    vehicles: vehicles.results as Vehicle[],
    items: items.results as ServiceItem[],
    services: services.results as Service[],
    lines: lines.results as ServiceLine[],
    readings: readings.results as Reading[],
    categories: (categories.results as { name: string }[]).map((c) => c.name),
  };
}

type OwnerRows = Awaited<ReturnType<typeof readOwnerRows>>;

/** The photo keys the Owner's rows refer to, each with its path inside the ZIP. */
function photoPaths(rows: OwnerRows): Map<string, string> {
  const paths = new Map<string, string>();
  for (const v of rows.vehicles) if (v.photo_key) paths.set(v.photo_key, VEHICLES_DIR + fileName(v.photo_key));
  for (const s of rows.services) if (s.receipt_key) paths.set(s.receipt_key, RECEIPTS_DIR + fileName(s.receipt_key));
  return paths;
}

/** data.json for the Owner's rows, referring only to the photos the ZIP holds (`written`). */
function toExportData(rows: OwnerRows, written: Map<string, string>, now: Date): ExportData {
  const items = groupBy(rows.items, (i) => i.vehicle_id);
  const itemNames = new Map(rows.items.map((i) => [i.id, i.name]));
  const services = groupBy(rows.services, (s) => s.vehicle_id);
  const lines = groupBy(rows.lines, (l) => l.service_id);
  const readings = groupBy(rows.readings, (r) => r.vehicle_id);
  const photo = (key: string | null) => (key === null ? null : (written.get(key) ?? null));

  const line = (l: ServiceLine): ExportLine => {
    const hasPart = l.part_brand !== null || l.part_spec !== null || l.part_position !== null || l.warranty_until !== null;
    return {
      description: l.description,
      cost: l.cost_sen === null ? null : fmtRM(l.cost_sen),
      category: l.category,
      schedule_item: l.service_item_id === null ? null : (itemNames.get(l.service_item_id) ?? null),
      part: hasPart
        ? { brand: l.part_brand, spec: l.part_spec, position: l.part_position, warranty_until: l.warranty_until }
        : null,
    };
  };

  const vehicle = (v: Vehicle): ExportVehicle => ({
    name: v.name,
    type: v.type,
    plate: v.plate,
    make: v.make,
    model: v.model,
    year: v.year,
    insurer: v.insurer,
    archived: v.archived === 1,
    photo: photo(v.photo_key),
    renewals: [
      ...(v.roadtax_expiry ? [{ name: "Road tax" as const, expires: v.roadtax_expiry }] : []),
      ...(v.insurance_expiry ? [{ name: "Insurance" as const, expires: v.insurance_expiry }] : []),
    ],
    schedule: (items.get(v.id) ?? []).map((i) => ({
      name: i.name,
      every_km: kmOrNull(i.interval_km),
      every_months: i.interval_months,
      baseline:
        i.baseline_date === null && i.baseline_km === null ? null : { date: i.baseline_date, km: kmOrNull(i.baseline_km) },
    })),
    services: (services.get(v.id) ?? []).map((s) => ({
      date: s.date,
      km: kmOrNull(s.odometer_km),
      workshop: s.workshop,
      total: fmtRM(s.total_sen),
      notes: s.notes,
      receipt: photo(s.receipt_key),
      lines: (lines.get(s.id) ?? []).map(line),
    })),
    odometer_readings: (readings.get(v.id) ?? []).map((r) => ({ date: r.date, km: fmtKm(r.km), source: r.source })),
  });

  return {
    format_version: 1,
    exported_at: now.toISOString(),
    categories: rows.categories,
    vehicles: rows.vehicles.map(vehicle),
  };
}

const enc = new TextEncoder();

/**
 * The Owner's export as a stream of ZIP bytes. Entries are stored, not deflated: photos are already
 * compressed. Photos are piped from R2 one at a time, each chunk waiting for the reader to take the last,
 * so memory holds about one chunk whatever the number of photos. data.json goes last, so it refers only to
 * photos that made it into the ZIP (one missing from R2 is written as null). The rows are read before the
 * stream starts, so a D1 failure is an error response rather than a broken download; an R2 failure part-way
 * aborts the stream.
 */
export async function exportZip(
  db: D1Database,
  bucket: R2Bucket,
  userId: number,
  now: Date,
): Promise<ReadableStream<Uint8Array>> {
  const rows = await readOwnerRows(db, userId);
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  const writer = writable.getWriter();
  const zip = new Zip((err, chunk, final) => {
    // Failed writes (a reader that went away) surface through writer.ready below; nothing to do here.
    if (err) return void writer.abort(err).catch(() => {});
    writer.write(chunk).catch(() => {});
    if (final) writer.close().catch(() => {});
  });
  const addFile = async (path: string, chunks: AsyncIterable<Uint8Array> | Uint8Array[]) => {
    const file = new ZipPassThrough(path);
    zip.add(file);
    for await (const chunk of chunks) {
      file.push(chunk);
      await writer.ready;
    }
    file.push(new Uint8Array(0), true);
    await writer.ready;
  };
  const write = async () => {
    const written = new Map<string, string>();
    for (const [key, path] of photoPaths(rows)) {
      const object = await bucket.get(key);
      if (!object) continue;
      await addFile(path, object.body as unknown as AsyncIterable<Uint8Array>);
      written.set(key, path);
    }
    await addFile("data.json", [enc.encode(JSON.stringify(toExportData(rows, written, now), null, 2))]);
    zip.end();
  };
  write().catch((e) => {
    console.error("data export failed", e instanceof Error ? e.message : e);
    writer.abort(e).catch(() => {});
  });
  return readable;
}
