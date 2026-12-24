import { MAX_OWN_CATEGORIES } from "./lib/categories";
import { dayStartKL } from "./lib/dates";
import type { LastDone } from "./lib/due";
import { groupBy } from "./lib/group-by";
import { TEMPLATES, type VehicleType } from "./lib/templates";

// Vehicle functions take userId and filter by vehicles.user_id. Item functions take a vehicleId the
// caller has already checked with getVehicle (or check it themselves, like updateVehicle).

/** Filters a table with a vehicle_id column to one vehicle of the user's. Binds (vehicleId, userId). */
const OWNED_VEHICLE = "vehicle_id IN (SELECT id FROM vehicles WHERE id = ? AND user_id = ?)";

/** Rows on any of the Owner's vehicles, archived ones too; the user id is bound as ?1. */
export const OWNER_VEHICLES = "vehicle_id IN (SELECT id FROM vehicles WHERE user_id = ?1)";

/** Which of the user's vehicles a query covers: one vehicle, or all those on the dashboard. */
type Scope = { userId: number; vehicleId: number } | { userId: number; active: true };

/** A `vehicle_id IN (...)` condition for the scope, with its bind values. */
function scoped(column: string, scope: Scope): { sql: string; binds: number[] } {
  return "vehicleId" in scope
    ? { sql: `${column} IN (SELECT id FROM vehicles WHERE id = ? AND user_id = ?)`, binds: [scope.vehicleId, scope.userId] }
    : { sql: `${column} IN (SELECT id FROM vehicles WHERE user_id = ? AND archived = 0)`, binds: [scope.userId] };
}

export interface Vehicle {
  id: number;
  user_id: number;
  type: VehicleType;
  name: string;
  plate: string;
  make: string;
  model: string;
  year: number | null;
  roadtax_expiry: string | null;
  insurance_expiry: string | null;
  insurer: string;
  archived: number;
  /** The Vehicle photo's R2 key, if it has one. */
  photo_key: string | null;
}

export type VehicleDetails = Omit<Vehicle, "id" | "user_id" | "archived" | "photo_key">;

export interface ServiceItem {
  id: number;
  vehicle_id: number;
  name: string;
  interval_km: number | null;
  interval_months: number | null;
  baseline_date: string | null;
  baseline_km: number | null;
  sort: number;
}

/** A schedule row as edited: rows with an id update that item, rows without one are new. */
export type ItemInput = Omit<ServiceItem, "id" | "vehicle_id" | "sort"> & { id?: number };

/** The vehicle columns a user edits, in one place for the SQL and the form. */
export const DETAIL_COLUMNS = [
  "type",
  "name",
  "plate",
  "make",
  "model",
  "year",
  "roadtax_expiry",
  "insurance_expiry",
  "insurer",
] as const satisfies readonly (keyof VehicleDetails)[];

const bindDetails = (v: VehicleDetails) => DETAIL_COLUMNS.map((k) => v[k]);

/** How many vehicles an owner can have, not counting archived ones: a morning's Reminder run works through them all. */
export const MAX_VEHICLES = 20;

/** Thrown by `createVehicle`, which has added nothing, when the owner already has MAX_VEHICLES. */
export class VehiclesFull extends Error {}

// Far above real use (a vehicle gets a handful of Services a year): these only bound what one owner can store.

/** How many Services a vehicle can have. */
export const MAX_SERVICES_PER_VEHICLE = 500;

/** How many manual Odometer readings a vehicle can have; a Service's own reading doesn't count. */
export const MAX_READINGS_PER_VEHICLE = 1000;

/** How many Services an owner can add in a Malaysia day, over all their vehicles. */
export const MAX_NEW_SERVICES_PER_DAY = 30;

/**
 * How many photos an owner can upload in a Malaysia day, on Service and vehicle forms, saved or not. Twice the
 * Services, so retries fit; scans have their own caps.
 */
export const MAX_PHOTO_UPLOADS_PER_DAY = 60;

/**
 * Inserts the vehicle and seeds its schedule from the template for its type. The cap is checked in the insert
 * itself, so vehicles added at the same moment can't both slip past it.
 */
export async function createVehicle(db: D1Database, userId: number, v: VehicleDetails): Promise<number> {
  // One batch (one transaction), so a vehicle never exists without its schedule. Inside it, the
  // user's highest vehicle id is the row just inserted. With no row inserted (the cap), changes() is 0 and
  // the schedule isn't either; it's one statement because changes() tells only of the statement before.
  const [inserted] = await db.batch<{ id: number }>([
    db
      .prepare(
        `INSERT INTO vehicles (user_id, ${DETAIL_COLUMNS.join(", ")}, created_at)
         SELECT ?, ${DETAIL_COLUMNS.map(() => "?").join(", ")}, ?
         WHERE (SELECT count(*) FROM vehicles WHERE user_id = ? AND archived = 0) < ? RETURNING id`,
      )
      .bind(userId, ...bindDetails(v), new Date().toISOString(), userId, MAX_VEHICLES),
    db
      .prepare(
        `INSERT INTO service_items (vehicle_id, name, interval_km, interval_months, sort)
         SELECT (SELECT max(id) FROM vehicles WHERE user_id = ?), value ->> 'name', value ->> 'interval_km',
           value ->> 'interval_months', key
         FROM json_each(?) WHERE changes() = 1`,
      )
      .bind(userId, JSON.stringify(TEMPLATES[v.type])),
  ]);
  if (inserted.results.length === 0) throw new VehiclesFull();
  return inserted.results[0].id;
}

/** The vehicle, or null if it doesn't exist or isn't this user's. Includes archived vehicles. */
export async function getVehicle(db: D1Database, userId: number, id: number): Promise<Vehicle | null> {
  return db.prepare("SELECT * FROM vehicles WHERE id = ? AND user_id = ?").bind(id, userId).first<Vehicle>();
}

/** The user's vehicles that aren't archived, by name. */
export async function listVehicles(db: D1Database, userId: number): Promise<Vehicle[]> {
  const { results } = await db
    .prepare("SELECT * FROM vehicles WHERE user_id = ? AND archived = 0 ORDER BY name COLLATE NOCASE, id")
    .bind(userId)
    .all<Vehicle>();
  return results;
}

/** The vehicle's schedule in display order. Empty if the vehicle isn't the user's. */
export async function listItems(db: D1Database, userId: number, vehicleId: number): Promise<ServiceItem[]> {
  const { results } = await itemsQuery(db, { userId, vehicleId }).all<ServiceItem>();
  return results;
}

function itemsQuery(db: D1Database, scope: Scope) {
  const where = scoped("vehicle_id", scope);
  return db.prepare(`SELECT * FROM service_items WHERE ${where.sql} ORDER BY sort, id`).bind(...where.binds);
}

/**
 * Saves the vehicle's details and replaces its schedule with `items`, in one batch: rows with an id
 * update that item, rows without one are inserted, and items left out are deleted. Ids that aren't
 * this vehicle's are treated as new rows. Returns false (changing nothing) if the vehicle isn't the user's.
 */
export async function updateVehicle(
  db: D1Database,
  userId: number,
  id: number,
  v: VehicleDetails,
  items: ItemInput[],
): Promise<boolean> {
  if (!(await getVehicle(db, userId, id))) return false;
  const existing = new Set((await listItems(db, userId, id)).map((i) => i.id));
  const kept = new Set(items.flatMap((i) => (i.id !== undefined && existing.has(i.id) ? [i.id] : [])));

  const statements = [
    db
      .prepare(`UPDATE vehicles SET ${DETAIL_COLUMNS.map((k) => `${k} = ?`).join(", ")} WHERE id = ? AND user_id = ?`)
      .bind(...bindDetails(v), id, userId),
    ...[...existing]
      .filter((itemId) => !kept.has(itemId))
      .map((itemId) => db.prepare("DELETE FROM service_items WHERE id = ? AND vehicle_id = ?").bind(itemId, id)),
    ...items.map((item, sort) => {
      const fields = [item.name, item.interval_km, item.interval_months, item.baseline_date, item.baseline_km, sort];
      return item.id !== undefined && kept.has(item.id)
        ? db
            .prepare(
              `UPDATE service_items SET name = ?, interval_km = ?, interval_months = ?, baseline_date = ?,
               baseline_km = ?, sort = ? WHERE id = ? AND vehicle_id = ?`,
            )
            .bind(...fields, item.id, id)
        : db
            .prepare(
              `INSERT INTO service_items (name, interval_km, interval_months, baseline_date, baseline_km, sort, vehicle_id)
               VALUES (?, ?, ?, ?, ?, ?, ?)`,
            )
            .bind(...fields, id);
    }),
  ];
  await db.batch(statements);
  return true;
}

/**
 * Sets the same Baseline (date and km, either may be null) on some of the vehicle's items, in one batch.
 * The caller has checked the vehicle is the user's; ids that aren't this vehicle's are skipped.
 */
export async function setBaselines(
  db: D1Database,
  vehicleId: number,
  itemIds: number[],
  date: string | null,
  km: number | null,
): Promise<void> {
  const stmt = db.prepare("UPDATE service_items SET baseline_date = ?, baseline_km = ? WHERE id = ? AND vehicle_id = ?");
  await db.batch(itemIds.map((id) => stmt.bind(date, km, id, vehicleId)));
}

/** The user's archived vehicles, by name. */
export async function listArchivedVehicles(db: D1Database, userId: number): Promise<Vehicle[]> {
  const { results } = await db
    .prepare("SELECT * FROM vehicles WHERE user_id = ? AND archived = 1 ORDER BY name COLLATE NOCASE, id")
    .bind(userId)
    .all<Vehicle>();
  return results;
}

/** How many of the user's vehicles are archived. */
export async function countArchivedVehicles(db: D1Database, userId: number): Promise<number> {
  const row = await db.prepare("SELECT count(*) AS n FROM vehicles WHERE user_id = ? AND archived = 1").bind(userId).first<{ n: number }>();
  return row?.n ?? 0;
}

/** Hides the vehicle from the dashboard. Returns false if it isn't the user's. */
export async function archiveVehicle(db: D1Database, userId: number, id: number): Promise<boolean> {
  const res = await db.prepare("UPDATE vehicles SET archived = 1 WHERE id = ? AND user_id = ?").bind(id, userId).run();
  return res.meta.changes > 0;
}

/** Brings an archived vehicle back to the dashboard, unless the owner already has MAX_VEHICLES there ("full"). */
export async function restoreVehicle(db: D1Database, userId: number, id: number): Promise<"restored" | "full" | "not_found"> {
  const res = await db
    .prepare(
      `UPDATE vehicles SET archived = 0 WHERE id = ?1 AND user_id = ?2
       AND (archived = 0 OR (SELECT count(*) FROM vehicles WHERE user_id = ?2 AND archived = 0) < ?3)`,
    )
    .bind(id, userId, MAX_VEHICLES)
    .run();
  if (res.meta.changes > 0) return "restored";
  return (await getVehicle(db, userId, id)) ? "full" : "not_found";
}

// ---- Services, their lines, and odometer readings ----

export interface Service {
  id: number;
  vehicle_id: number;
  date: string;
  /** Null when the owner doesn't know the km; such a Service has no Odometer reading. */
  odometer_km: number | null;
  workshop: string;
  total_sen: number;
  notes: string;
  receipt_key: string | null;
}

export interface ServiceLine {
  id: number;
  service_id: number;
  description: string;
  cost_sen: number | null;
  service_item_id: number | null;
  sort: number;
  part_brand: string | null;
  part_spec: string | null;
  part_position: string | null;
  warranty_until: string | null;
  /** A built-in category or one of the owner's own, by name. */
  category: string | null;
}

export type ServiceWithLines = Service & { lines: ServiceLine[] };

export type LineInput = Pick<
  ServiceLine,
  | "description"
  | "cost_sen"
  | "service_item_id"
  | "part_brand"
  | "part_spec"
  | "part_position"
  | "warranty_until"
  | "category"
>;
export type ServiceInput = Pick<Service, "date" | "odometer_km" | "workshop" | "total_sen" | "notes" | "receipt_key"> & {
  lines: LineInput[];
  /** Own categories typed on the lines' pickers, created along with the service. */
  new_categories: string[];
};

export interface Reading {
  id: number;
  vehicle_id: number;
  date: string;
  km: number;
  source: "service" | "manual";
  service_id: number | null;
}

// Inside a batch, the vehicle's highest service id is the service just inserted.
const NEW_SERVICE_ID = "(SELECT max(id) FROM services WHERE vehicle_id = ?)";

/** Line inserts for a service. A schedule item that isn't this vehicle's is stored as no link. */
function insertLines(db: D1Database, serviceId: number | null, vehicleId: number, lines: LineInput[]) {
  const serviceRef = serviceId === null ? NEW_SERVICE_ID : "?";
  const stmt = db.prepare(
    `INSERT INTO service_lines
       (service_id, description, cost_sen, service_item_id, sort, part_brand, part_spec, part_position, warranty_until, category)
     VALUES (${serviceRef}, ?, ?, (SELECT id FROM service_items WHERE id = ? AND vehicle_id = ?), ?, ?, ?, ?, ?, ?)`,
  );
  return lines.map((l, sort) =>
    stmt.bind(
      serviceId ?? vehicleId,
      l.description,
      l.cost_sen,
      l.service_item_id,
      vehicleId,
      sort,
      l.part_brand,
      l.part_spec,
      l.part_position,
      l.warranty_until,
      l.category,
    ),
  );
}

/** Which cap on new Services is reached: the vehicle's, or the owner's for the day. */
export type ServiceCap = "vehicle" | "day";

/** Thrown by `createService`, which has written nothing, when a cap on new Services is reached. */
export class ServicesFull extends Error {
  constructor(readonly cap: ServiceCap) {
    super();
  }
}

/** The vehicle's Services. Binds (vehicleId). */
const VEHICLE_SERVICES = "(SELECT count(*) FROM services WHERE vehicle_id = ?)";
/** The owner's Services created since a moment, on archived vehicles too. Binds (userId, since). */
const OWNER_SERVICES_SINCE = `(SELECT count(*) FROM services
  WHERE vehicle_id IN (SELECT id FROM vehicles WHERE user_id = ?) AND created_at >= ?)`;

/** The cap that stops another Service being added to the owner's vehicle now, or null if there's room. */
export async function serviceCapReached(
  db: D1Database,
  userId: number,
  vehicleId: number,
  now = new Date(),
): Promise<ServiceCap | null> {
  const n = await db
    .prepare(`SELECT ${VEHICLE_SERVICES} AS vehicle, ${OWNER_SERVICES_SINCE} AS day`)
    .bind(vehicleId, userId, dayStartKL(now))
    .first<Record<ServiceCap, number>>();
  if (n!.vehicle >= MAX_SERVICES_PER_VEHICLE) return "vehicle";
  return n!.day >= MAX_NEW_SERVICES_PER_DAY ? "day" : null;
}

/**
 * Writes the service, its lines, its odometer reading (if it has a km) and any new own categories in
 * one batch.
 * Returns the new id, or null (writing nothing) if the vehicle isn't the user's. The caps are checked in the
 * insert itself, so Services added at the same moment can't all slip past them.
 */
export async function createService(
  db: D1Database,
  userId: number,
  vehicleId: number,
  s: ServiceInput,
): Promise<number | null> {
  if (!(await getVehicle(db, userId, vehicleId))) return null;
  const now = new Date();
  // At a cap the vehicle id comes out NULL, which the column refuses, so the whole batch rolls back. Inserting no
  // row instead would let the statements after it run, and put these lines on the vehicle's previous service.
  const batch = db.batch<{ id: number }>([
    db
      .prepare(
        `INSERT INTO services (vehicle_id, date, odometer_km, workshop, total_sen, notes, receipt_key, created_at)
         VALUES (CASE WHEN ${VEHICLE_SERVICES} < ? AND ${OWNER_SERVICES_SINCE} < ? THEN ? END, ?, ?, ?, ?, ?, ?, ?)
         RETURNING id`,
      )
      .bind(
        vehicleId,
        MAX_SERVICES_PER_VEHICLE,
        userId,
        dayStartKL(now),
        MAX_NEW_SERVICES_PER_DAY,
        vehicleId,
        s.date,
        s.odometer_km,
        s.workshop,
        s.total_sen,
        s.notes,
        s.receipt_key,
        now.toISOString(),
      ),
    ...insertLines(db, null, vehicleId, s.lines),
    ...(s.odometer_km === null
      ? []
      : [
          db
            .prepare(
              `INSERT INTO odometer_readings (vehicle_id, date, km, source, service_id)
               VALUES (?, ?, ?, 'service', ${NEW_SERVICE_ID})`,
            )
            .bind(vehicleId, s.date, s.odometer_km, vehicleId),
        ]),
    ...insertOwnCategories(db, userId, s.new_categories),
  ]);
  try {
    const [inserted] = await batch;
    return inserted.results[0].id;
  } catch (e) {
    // Only the insert's own refusal is a cap. After any other failure the service may even have been saved.
    if (!(e instanceof Error && e.message.includes("NOT NULL constraint failed: services.vehicle_id"))) throw e;
    const cap = await serviceCapReached(db, userId, vehicleId, now);
    if (cap) throw new ServicesFull(cap);
    // A service was deleted since the insert was refused, so there's room now.
    return createService(db, userId, vehicleId, s);
  }
}

/**
 * The vehicle's Service saved at or after `since` with the same date, km, total and lines (each line's
 * description, cost and Schedule item, in order), if any: the same new-Service form sent twice.
 */
export async function recentTwin(
  db: D1Database,
  userId: number,
  vehicleId: number,
  s: Pick<ServiceInput, "date" | "odometer_km" | "total_sen" | "lines">,
  since: string,
): Promise<number | null> {
  const { results: candidates } = await db
    .prepare(
      `SELECT s.id FROM services s JOIN vehicles v ON v.id = s.vehicle_id
       WHERE v.user_id = ? AND s.vehicle_id = ? AND s.date = ? AND s.odometer_km IS ? AND s.total_sen = ?
         AND s.created_at >= ?
       ORDER BY s.id DESC`,
    )
    .bind(userId, vehicleId, s.date, s.odometer_km, s.total_sen, since)
    .all<{ id: number }>();
  const shape = (l: Pick<ServiceLine, "description" | "cost_sen" | "service_item_id">) =>
    `${l.description}|${l.cost_sen ?? ""}|${l.service_item_id ?? ""}`;
  const wanted = s.lines.map(shape).join("\n");
  for (const { id } of candidates) {
    const { results } = await db
      .prepare("SELECT description, cost_sen, service_item_id FROM service_lines WHERE service_id = ? ORDER BY sort, id")
      .bind(id)
      .all<Pick<ServiceLine, "description" | "cost_sen" | "service_item_id">>();
    if (results.map(shape).join("\n") === wanted) return id;
  }
  return null;
}

/** The service with its lines, or null if it doesn't exist or isn't the user's. */
export async function getService(db: D1Database, userId: number, id: number): Promise<ServiceWithLines | null> {
  const service = await db
    .prepare(
      `SELECT s.* FROM services s JOIN vehicles v ON v.id = s.vehicle_id
       WHERE s.id = ? AND v.user_id = ?`,
    )
    .bind(id, userId)
    .first<Service>();
  if (!service) return null;
  const { results } = await db
    .prepare("SELECT * FROM service_lines WHERE service_id = ? ORDER BY sort, id")
    .bind(id)
    .all<ServiceLine>();
  return { ...service, lines: results };
}

/**
 * Replaces the service's fields and lines, and moves its reading: a km cleared deletes the reading,
 * a km added creates one. Returns false if it isn't the user's.
 */
export async function updateService(db: D1Database, userId: number, id: number, s: ServiceInput): Promise<boolean> {
  const current = await getService(db, userId, id);
  if (!current) return false;
  await db.batch([
    ...insertOwnCategories(db, userId, s.new_categories),
    db
      .prepare(
        "UPDATE services SET date = ?, odometer_km = ?, workshop = ?, total_sen = ?, notes = ?, receipt_key = ? WHERE id = ?",
      )
      .bind(s.date, s.odometer_km, s.workshop, s.total_sen, s.notes, s.receipt_key, id),
    db.prepare("DELETE FROM service_lines WHERE service_id = ?").bind(id),
    ...insertLines(db, id, current.vehicle_id, s.lines),
    s.odometer_km === null
      ? db.prepare("DELETE FROM odometer_readings WHERE service_id = ?").bind(id)
      : db
          .prepare(
            `INSERT INTO odometer_readings (vehicle_id, date, km, source, service_id) VALUES (?, ?, ?, 'service', ?)
             ON CONFLICT (service_id) DO UPDATE SET date = excluded.date, km = excluded.km`,
          )
          .bind(current.vehicle_id, s.date, s.odometer_km, id),
  ]);
  return true;
}

/**
 * Deletes the service with its lines and odometer reading. Returns its vehicle and receipt key (for
 * the caller to remove from storage), or null if it isn't the user's.
 */
export async function deleteService(
  db: D1Database,
  userId: number,
  id: number,
): Promise<{ vehicleId: number; receiptKey: string | null } | null> {
  const service = await getService(db, userId, id);
  if (!service) return null;
  // The schema cascades the service's lines and reading.
  await db.prepare("DELETE FROM services WHERE id = ?").bind(id).run();
  return { vehicleId: service.vehicle_id, receiptKey: service.receipt_key };
}


/** The vehicle's services, newest first. Empty if the vehicle isn't the user's. */
export async function listServices(db: D1Database, userId: number, vehicleId: number): Promise<Service[]> {
  const { results } = await db
    .prepare(`SELECT * FROM services WHERE ${OWNED_VEHICLE} ORDER BY date DESC, odometer_km DESC, id DESC`)
    .bind(vehicleId, userId)
    .all<Service>();
  return results;
}

export type CategoryLine = ServiceLine & Pick<Service, "date" | "odometer_km" | "workshop">;

/** The categories the vehicle's lines use, in no particular order. Empty if the vehicle isn't the user's. */
export async function usedCategories(db: D1Database, userId: number, vehicleId: number): Promise<string[]> {
  const { results } = await db
    .prepare(
      `SELECT DISTINCT l.category FROM service_lines l JOIN services s ON s.id = l.service_id
       WHERE s.${OWNED_VEHICLE} AND l.category IS NOT NULL`,
    )
    .bind(vehicleId, userId)
    .all<{ category: string }>();
  return results.map((r) => r.category);
}

/** The vehicle's lines in one category with their service's date, km and workshop, newest first. */
export async function listCategoryLines(
  db: D1Database,
  userId: number,
  vehicleId: number,
  category: string,
): Promise<CategoryLine[]> {
  const { results } = await db
    .prepare(
      `SELECT l.*, s.date, s.odometer_km, s.workshop FROM service_lines l JOIN services s ON s.id = l.service_id
       WHERE s.${OWNED_VEHICLE} AND l.category = ?
       ORDER BY s.date DESC, s.odometer_km DESC, s.id DESC, l.sort, l.id`,
    )
    .bind(vehicleId, userId, category)
    .all<CategoryLine>();
  return results;
}

// ---- Own categories ----

export interface OwnCategory {
  id: number;
  name: string;
  /** How many of the owner's lines use it, on any of their vehicles, archived or not. */
  lines: number;
}

/** Filters service_lines to those on any of the user's vehicles. Binds (userId). */
const USER_LINES = "service_id IN (SELECT s.id FROM services s JOIN vehicles v ON v.id = s.vehicle_id WHERE v.user_id = ?)";

/**
 * Creates the user's own categories that don't exist yet (a name differing only in case exists). The form checks
 * the limit first; it's checked again in the insert, so services saved at the same moment can't pass it. A name
 * left out that way stays as text on its line.
 */
function insertOwnCategories(db: D1Database, userId: number, names: string[]) {
  const stmt = db.prepare(
    `INSERT OR IGNORE INTO categories (user_id, name, created_at)
     SELECT ?1, ?2, ?3 WHERE (SELECT count(*) FROM categories WHERE user_id = ?1) < ?4`,
  );
  return names.map((name) => stmt.bind(userId, name, new Date().toISOString(), MAX_OWN_CATEGORIES));
}

/** The user's own categories by name, with how many lines use each. */
export async function listOwnCategories(db: D1Database, userId: number): Promise<OwnCategory[]> {
  const { results } = await db
    .prepare(
      `SELECT c.id, c.name, (SELECT COUNT(*) FROM service_lines WHERE category = c.name AND ${USER_LINES}) AS lines
       FROM categories c WHERE c.user_id = ? ORDER BY c.name COLLATE NOCASE, c.id`,
    )
    .bind(userId, userId)
    .all<OwnCategory>();
  return results;
}

/** The names of the user's own categories, in the order they're offered after the built-in ones. */
export async function listOwnCategoryNames(db: D1Database, userId: number): Promise<string[]> {
  const { results } = await db
    .prepare("SELECT name FROM categories WHERE user_id = ? ORDER BY name COLLATE NOCASE, id")
    .bind(userId)
    .all<{ name: string }>();
  return results.map((r) => r.name);
}

/**
 * Renames the user's own category and every one of their lines that uses it. The caller checks the
 * name. Returns false if the category isn't the user's.
 */
export async function renameOwnCategory(db: D1Database, userId: number, id: number, name: string): Promise<boolean> {
  const current = await db
    .prepare("SELECT name FROM categories WHERE id = ? AND user_id = ?")
    .bind(id, userId)
    .first<{ name: string }>();
  if (!current) return false;
  await db.batch([
    db.prepare("UPDATE categories SET name = ? WHERE id = ?").bind(name, id),
    db.prepare(`UPDATE service_lines SET category = ? WHERE category = ? AND ${USER_LINES}`).bind(name, current.name, userId),
  ]);
  return true;
}

/** Deletes the user's own category if no line uses it. Returns whether it was deleted. */
export async function deleteOwnCategory(db: D1Database, userId: number, id: number): Promise<boolean> {
  const { meta } = await db
    .prepare(
      `DELETE FROM categories WHERE id = ? AND user_id = ?
       AND NOT EXISTS (SELECT 1 FROM service_lines WHERE category = categories.name AND ${USER_LINES})`,
    )
    .bind(id, userId, userId)
    .run();
  return meta.changes > 0;
}

export type YearTotal = { year: string; total_sen: number };

/** Total spent per calendar year, newest year first. */
export async function yearTotals(db: D1Database, userId: number, vehicleId: number): Promise<YearTotal[]> {
  const { results } = await db
    .prepare(
      `SELECT substr(date, 1, 4) AS year, SUM(total_sen) AS total_sen FROM services
       WHERE ${OWNED_VEHICLE} GROUP BY year ORDER BY year DESC`,
    )
    .bind(vehicleId, userId)
    .all<YearTotal>();
  return results;
}

/** The vehicle's odometer readings, oldest first. */
export async function listReadings(db: D1Database, userId: number, vehicleId: number): Promise<Reading[]> {
  const { results } = await readingsQuery(db, { userId, vehicleId }).all<Reading>();
  return results;
}

function readingsQuery(db: D1Database, scope: Scope) {
  const where = scoped("vehicle_id", scope);
  return db.prepare(`SELECT * FROM odometer_readings WHERE ${where.sql} ORDER BY date, km, id`).bind(...where.binds);
}

/** Thrown by `addReading`, which has added nothing, when the vehicle already has MAX_READINGS_PER_VEHICLE. */
export class ReadingsFull extends Error {}

/**
 * Adds a manual reading. Returns false (writing nothing) if the vehicle isn't the user's. The cap is checked
 * in the insert itself, so readings added at the same moment can't both slip past it.
 */
export async function addReading(
  db: D1Database,
  userId: number,
  vehicleId: number,
  date: string,
  km: number,
): Promise<boolean> {
  const res = await db
    .prepare(
      `INSERT INTO odometer_readings (vehicle_id, date, km, source)
       SELECT id, ?, ?, 'manual' FROM vehicles WHERE id = ? AND user_id = ?
         AND (SELECT count(*) FROM odometer_readings WHERE vehicle_id = vehicles.id AND source = 'manual') < ?`,
    )
    .bind(date, km, vehicleId, userId, MAX_READINGS_PER_VEHICLE)
    .run();
  if (res.meta.changes > 0) return true;
  if (await getVehicle(db, userId, vehicleId)) throw new ReadingsFull();
  return false;
}

/**
 * Deletes a manual reading (a service's reading changes with the service). Returns its vehicle id,
 * or null if it isn't a manual reading of the user's.
 */
export async function deleteManualReading(db: D1Database, userId: number, id: number): Promise<number | null> {
  const row = await db
    .prepare(
      `DELETE FROM odometer_readings WHERE id = ? AND source = 'manual'
         AND vehicle_id IN (SELECT id FROM vehicles WHERE user_id = ?)
       RETURNING vehicle_id`,
    )
    .bind(id, userId)
    .first<{ vehicle_id: number }>();
  return row?.vehicle_id ?? null;
}

/** Readings on the same day can be in either order, but more than this apart is a typo. */
export const SAME_DAY_KM = 1000;

/**
 * The nearest-dated reading that contradicts `km` on `date` (an earlier reading with more km, a
 * later one with fewer, or one that same day over SAME_DAY_KM away), ignoring the reading of
 * `excludeServiceId`. Null when consistent.
 */
export async function findOdometerConflict(
  db: D1Database,
  userId: number,
  vehicleId: number,
  date: string,
  km: number,
  excludeServiceId: number | null = null,
): Promise<Pick<Reading, "date" | "km"> | null> {
  return db
    .prepare(
      `SELECT date, km FROM odometer_readings
       WHERE ${OWNED_VEHICLE}
         AND ((date < ? AND km > ?) OR (date > ? AND km < ?) OR (date = ? AND abs(km - ?) > ${SAME_DAY_KM}))
         AND (? IS NULL OR service_id IS NULL OR service_id != ?)
       ORDER BY abs(julianday(date) - julianday(?)) LIMIT 1`,
    )
    .bind(vehicleId, userId, date, km, date, km, date, km, excludeServiceId, excludeServiceId, date)
    .first<Pick<Reading, "date" | "km">>();
}

/** One vehicle's schedule, last-done points and odometer readings (oldest first), in one round trip. */
export async function vehicleDueData(
  db: D1Database,
  userId: number,
  vehicleId: number,
): Promise<{ items: ServiceItem[]; lastDone: Map<number, LastDone>; readings: Reading[] }> {
  const scope = { userId, vehicleId };
  const [items, lastDone, readings] = await db.batch<unknown>([
    itemsQuery(db, scope),
    lastDoneQuery(db, scope),
    readingsQuery(db, scope),
  ]);
  return {
    items: items.results as ServiceItem[],
    lastDone: toLastDone(lastDone.results as LastDoneRow[]),
    readings: readings.results as Reading[],
  };
}

type LastDoneRow = { vehicle_id: number; item_id: number; date: string; km: number | null };

function lastDoneQuery(db: D1Database, scope: Scope) {
  const where = scoped("s.vehicle_id", scope);
  return db
    .prepare(
      `SELECT s.vehicle_id, l.service_item_id AS item_id, s.date, s.odometer_km AS km
       FROM service_lines l JOIN services s ON s.id = l.service_id
       WHERE l.service_item_id IS NOT NULL AND ${where.sql}
       ORDER BY s.date, s.odometer_km`,
    )
    .bind(...where.binds);
}

// Rows come oldest first, so the latest service for each item wins. On one date, a Service with a km
// (SQLite sorts NULL first) wins over one without.
const toLastDone = (rows: LastDoneRow[]) => new Map(rows.map((r) => [r.item_id, { date: r.date, km: r.km }]));

/** One vehicle's schedule, last-done points and Odometer readings: what its Due snapshot is worked out from. */
export type DueData = {
  vehicle: Vehicle;
  items: ServiceItem[];
  lastDone: Map<number, LastDone>;
  readings: Reading[];
};

/** Everything the dashboard needs for the user's active vehicles, in one round trip. */
export async function dashboardData(
  db: D1Database,
  userId: number,
): Promise<{ vehicles: DueData[]; archivedCount: number }> {
  const active = { userId, active: true } as const;
  const [vehicles, archived, items, lastDone, readings] = await db.batch<unknown>([
    db.prepare("SELECT * FROM vehicles WHERE user_id = ? AND archived = 0 ORDER BY name COLLATE NOCASE, id").bind(userId),
    db.prepare("SELECT count(*) AS n FROM vehicles WHERE user_id = ? AND archived = 1").bind(userId),
    itemsQuery(db, active),
    lastDoneQuery(db, active),
    readingsQuery(db, active),
  ]);
  const byVehicle = <T extends { vehicle_id: number }>(rows: unknown[]) => groupBy(rows as T[], (r) => r.vehicle_id);
  const itemsOf = byVehicle<ServiceItem>(items.results);
  const lastDoneOf = byVehicle<LastDoneRow>(lastDone.results);
  const readingsOf = byVehicle<Reading>(readings.results);
  return {
    archivedCount: (archived.results[0] as { n: number }).n,
    vehicles: (vehicles.results as Vehicle[]).map((vehicle) => ({
      vehicle,
      items: itemsOf.get(vehicle.id) ?? [],
      lastDone: toLastDone(lastDoneOf.get(vehicle.id) ?? []),
      readings: readingsOf.get(vehicle.id) ?? [],
    })),
  };
}

/** True if any service already uses this receipt key. */
/** The user's service that already holds this receipt photo, if any (on any of their vehicles). */
export async function serviceWithReceipt(
  db: D1Database,
  userId: number,
  key: string,
): Promise<{ id: number; vehicle_id: number } | null> {
  return db
    .prepare(
      `SELECT s.id, s.vehicle_id FROM services s JOIN vehicles v ON v.id = s.vehicle_id
       WHERE s.receipt_key = ? AND v.user_id = ? LIMIT 1`,
    )
    .bind(key, userId)
    .first<{ id: number; vehicle_id: number }>();
}

export async function receiptKeyInUse(db: D1Database, key: string): Promise<boolean> {
  return (await db.prepare("SELECT 1 FROM services WHERE receipt_key = ? LIMIT 1").bind(key).first()) !== null;
}

/**
 * Which of `keys` a service (receipt) or vehicle (photo) references. Storage maintenance across all users, so unlike the rest of
 * this module it isn't scoped to one user; it returns only keys the caller already holds.
 */
export async function referencedPhotoKeys(db: D1Database, keys: string[]): Promise<Set<string>> {
  const found = new Set<string>();
  for (let i = 0; i < keys.length; i += 50) {
    const chunk = keys.slice(i, i + 50);
    const marks = chunk.map(() => "?").join(", ");
    const { results } = await db
      .prepare(
        `SELECT receipt_key AS key FROM services WHERE receipt_key IN (${marks})
         UNION SELECT photo_key FROM vehicles WHERE photo_key IN (${marks})`,
      )
      .bind(...chunk, ...chunk)
      .all<{ key: string }>();
    for (const r of results) found.add(r.key);
  }
  return found;
}

/** Where the next orphan photo cleanup carries on listing `prefix`, or null for the beginning. */
export async function cleanupCursor(db: D1Database, prefix: string): Promise<string | null> {
  const row = await db.prepare("SELECT cursor FROM cleanup_cursor WHERE prefix = ?").bind(prefix).first<{ cursor: string | null }>();
  return row?.cursor ?? null;
}

export async function saveCleanupCursor(db: D1Database, prefix: string, cursor: string | null): Promise<void> {
  await db
    .prepare("INSERT INTO cleanup_cursor (prefix, cursor) VALUES (?, ?) ON CONFLICT (prefix) DO UPDATE SET cursor = excluded.cursor")
    .bind(prefix, cursor)
    .run();
}

// ---- Daily scan caps ----
// Counted per Google account, under `scanAccountKey` (ADR 0005).

/**
 * Counts one scan for the account on `today` if it's under `perUser` and everyone together is under
 * `global`. One statement, so it's atomic: simultaneous scans can't both slip past a limit. The
 * SELECT's WHERE guards the overall limit (no row is proposed once it's reached); the upsert's WHERE
 * guards the account's own.
 * Returns whether the scan may go ahead.
 */
export async function takeScan(
  db: D1Database,
  accountKey: string,
  today: string,
  perUser: number,
  global: number,
): Promise<boolean> {
  const res = await db
    .prepare(
      `INSERT INTO scan_quota (account_key, date, count)
       SELECT ?1, ?2, 1 WHERE ?3 > 0 AND (SELECT coalesce(sum(count), 0) FROM scan_quota WHERE date = ?2) < ?4
       ON CONFLICT (account_key, date) DO UPDATE SET count = count + 1 WHERE count < ?3`,
    )
    .bind(accountKey, today, perUser, global)
    .run();
  return res.meta.changes === 1;
}

/** Which cap refused a scan `takeScan` turned down: the account's own if that's used up, else everyone's. */
export async function scanCapReached(
  db: D1Database,
  accountKey: string,
  today: string,
  perUser: number,
): Promise<"per_user" | "global"> {
  const row = await db
    .prepare("SELECT count FROM scan_quota WHERE account_key = ? AND date = ?")
    .bind(accountKey, today)
    .first<{ count: number }>();
  return (row?.count ?? 0) >= perUser ? "per_user" : "global";
}

/** Scans the account can still make on `today`: the smaller of its own and everyone's remaining allowance. */
export async function scansLeft(
  db: D1Database,
  accountKey: string,
  today: string,
  perUser: number,
  global: number,
): Promise<number> {
  const row = await db
    .prepare(
      `SELECT coalesce(sum(CASE WHEN account_key = ? THEN count END), 0) AS mine, coalesce(sum(count), 0) AS everyone
       FROM scan_quota WHERE date = ?`,
    )
    .bind(accountKey, today)
    .first<{ mine: number; everyone: number }>();
  return Math.max(0, Math.min(perUser - row!.mine, global - row!.everyone));
}

/** Undoes one counted scan, for when the scan couldn't actually run (e.g. the photo couldn't be stored). */
export async function giveBackScan(db: D1Database, accountKey: string, today: string): Promise<void> {
  await db
    .prepare("UPDATE scan_quota SET count = count - 1 WHERE account_key = ? AND date = ? AND count > 0")
    .bind(accountKey, today)
    .run();
}

// ---- Daily limit on photo uploads ----

/**
 * Counts one photo upload for the owner on `today` if they're under MAX_PHOTO_UPLOADS_PER_DAY. One statement, so
 * uploads at the same moment can't all slip past it. Returns whether the photo may be stored.
 */
export async function takePhotoUpload(db: D1Database, userId: number, today: string): Promise<boolean> {
  const res = await db
    .prepare(
      `INSERT INTO photo_uploads (user_id, date, count) VALUES (?1, ?2, 1)
       ON CONFLICT (user_id, date) DO UPDATE SET count = count + 1 WHERE count < ?3`,
    )
    .bind(userId, today, MAX_PHOTO_UPLOADS_PER_DAY)
    .run();
  return res.meta.changes === 1;
}

/** Deletes the scan and photo upload counts from before `today`, which no limit reads. */
export async function pruneDailyCounts(db: D1Database, today: string): Promise<void> {
  await db.batch(
    ["scan_quota", "photo_uploads"].map((table) => db.prepare(`DELETE FROM ${table} WHERE date < ?`).bind(today)),
  );
}

/**
 * The vehicle's services with their lines, oldest first (as a service book reads), in one round trip.
 * A Service with no km comes last within its date.
 */
export async function listServicesWithLines(
  db: D1Database,
  userId: number,
  vehicleId: number,
): Promise<ServiceWithLines[]> {
  const own = scoped("s.vehicle_id", { userId, vehicleId });
  const [services, lines] = await db.batch<unknown>([
    db.prepare(`SELECT * FROM services s WHERE ${own.sql} ORDER BY date, odometer_km IS NULL, odometer_km, id`).bind(...own.binds),
    db
      .prepare(
        `SELECT l.* FROM service_lines l JOIN services s ON s.id = l.service_id
         WHERE ${own.sql} ORDER BY l.service_id, l.sort, l.id`,
      )
      .bind(...own.binds),
  ]);
  const byService = new Map<number, ServiceLine[]>();
  for (const l of lines.results as ServiceLine[]) {
    const list = byService.get(l.service_id);
    if (list) list.push(l);
    else byService.set(l.service_id, [l]);
  }
  return (services.results as Service[]).map((s) => ({ ...s, lines: byService.get(s.id) ?? [] }));
}

/** Sets or clears the vehicle's photo, returning the key it had, or undefined if it isn't the user's. */
export async function setVehiclePhoto(
  db: D1Database,
  userId: number,
  vehicleId: number,
  key: string | null,
): Promise<string | null | undefined> {
  const current = await getVehicle(db, userId, vehicleId);
  if (!current) return undefined;
  await db.prepare("UPDATE vehicles SET photo_key = ? WHERE id = ? AND user_id = ?").bind(key, vehicleId, userId).run();
  return current.photo_key;
}
