import { env } from "cloudflare:workers";
import { signSession } from "../src/session";
import { createVehicle, getVehicle, listItems, type Vehicle } from "../src/db";
import type { VehicleType } from "../src/lib/templates";
import { getSessionVersion, signInUser } from "../src/users";

/** Creates a user directly (as if they had signed in with Google) and returns its id. */
export async function makeUser(email = "someone@example.com"): Promise<number> {
  return (await signInUser(env.DB, `sub-${crypto.randomUUID()}`, email)).id;
}

/** Creates a vehicle with its template schedule directly (as if added through the form) and returns it. */
export async function makeVehicle(userId: number, type: VehicleType = "car", name = "Myvi"): Promise<Vehicle> {
  const details = { type, name, plate: "", make: "", model: "", year: null, roadtax_expiry: null, insurance_expiry: null, insurer: "" };
  const id = await createVehicle(env.DB, userId, details);
  return (await getVehicle(env.DB, userId, id))!;
}

/**
 * Request headers as if the given user had just signed in (a deleted one gets the cookie they'd have kept), sent from
 * one of Lejar's own pages (POSTs need that). The cookie has the name used on localhost, where app.request("/path")
 * goes; pass `deployed` for a request to any other host.
 */
export async function sessionHeaders(userId: number, { deployed = false } = {}): Promise<Record<string, string>> {
  const version = (await getSessionVersion(env.DB, userId)) ?? 0;
  return {
    cookie: `${deployed ? "__Host-lejar_session" : "lejar_session"}=${await signSession({ userId, version }, env.SESSION_SECRET)}`,
    origin: env.APP_ORIGIN,
  };
}

/** A POST of urlencoded form fields as a browser sends it, Content-Length included. */
export function formPostInit(headers: Record<string, string>, fields: Record<string, string>) {
  const body = new URLSearchParams(fields).toString();
  return {
    method: "POST",
    headers: { ...headers, "content-type": "application/x-www-form-urlencoded", "content-length": String(body.length) },
    body,
  };
}

/** POSTs urlencoded form fields as the given user. */
export async function postForm(
  app: { request: (path: string, init: RequestInit, env: Cloudflare.Env) => Response | Promise<Response> },
  path: string,
  userId: number,
  fields: Record<string, string>,
  bindings: Cloudflare.Env = env,
): Promise<Response> {
  return app.request(path, formPostInit(await sessionHeaders(userId), fields), bindings);
}

/** A vehicle's schedule, read as its owner. */
export async function itemsOf(vehicleId: number) {
  const owner = await env.DB.prepare("SELECT user_id FROM vehicles WHERE id = ?").bind(vehicleId).first<{ user_id: number }>();
  return listItems(env.DB, owner!.user_id, vehicleId);
}

/**
 * Starts a vehicle's schedule (as if the owner had set one last-done date) on its last item, leaving the
 * others unknown, so the dashboard shows its rows rather than the "not started" row.
 */
export async function startSchedule(vehicleId: number, date = "2026-10-01") {
  const items = await itemsOf(vehicleId);
  await env.DB.prepare("UPDATE service_items SET baseline_date = ? WHERE id = ?").bind(date, items.at(-1)!.id).run();
}

/** Gives a vehicle `count` plain Services created at `createdAt`, straight in the database. */
export async function seedServices(vehicleId: number, count: number, createdAt: string) {
  await env.DB.prepare(
    `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?)
     INSERT INTO services (vehicle_id, date, total_sen, created_at) SELECT ?, '2025-01-01', 100, ? FROM n`,
  )
    .bind(count, vehicleId, createdAt)
    .run();
}

/** Gives a vehicle `count` manual Odometer readings of 1,000 km, straight in the database. */
export async function seedReadings(vehicleId: number, count: number) {
  await env.DB.prepare(
    `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?)
     INSERT INTO odometer_readings (vehicle_id, date, km, source) SELECT ?, '2025-01-01', 1000, 'manual' FROM n`,
  )
    .bind(count, vehicleId)
    .run();
}

/** Counts `count` photo uploads for the Owner on `date`, straight in the database. */
export async function seedPhotoUploads(userId: number, date: string, count: number) {
  await env.DB.prepare("INSERT INTO photo_uploads (user_id, date, count) VALUES (?, ?, ?)").bind(userId, date, count).run();
}

/** Gives the Owner `count` own Categories, named "Own 1", "Own 2" and so on, straight in the database. */
export async function seedOwnCategories(userId: number, count: number) {
  await env.DB.prepare(
    `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?)
     INSERT INTO categories (user_id, name, created_at) SELECT ?, 'Own ' || i, '2026-01-01' FROM n`,
  )
    .bind(count, userId)
    .run();
}
