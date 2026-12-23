import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

const db = env.MIGRATION_DB;
const upTo0010 = env.TEST_MIGRATIONS.filter((m) => m.name < "0011");
const upTo0011 = env.TEST_MIGRATIONS.filter((m) => m.name < "0012");

async function rows(sql: string) {
  return (await db.prepare(sql).all()).results;
}

describe("migration 0011: account ids are never reused", () => {
  it("keeps every Owner, id and row that refers to one", async () => {
    await applyD1Migrations(db, upTo0010);
    const at = "2026-11-01T00:00:00.000Z";
    await db.batch([
      db.prepare("INSERT INTO users (id, google_sub, email, created_at) VALUES (3, 'sub-a', 'a@example.com', ?)").bind(at),
      db.prepare("INSERT INTO users (id, google_sub, email, created_at) VALUES (7, 'sub-b', 'b@example.com', ?)").bind(at),
      db.prepare("INSERT INTO vehicles (id, user_id, type, name, created_at) VALUES (10, 7, 'car', 'Myvi', ?)").bind(at),
      db.prepare("INSERT INTO service_items (id, vehicle_id, name, interval_km) VALUES (20, 10, 'Engine oil', 5000)"),
      db.prepare("INSERT INTO services (id, vehicle_id, date, odometer_km, total_sen, created_at) VALUES (30, 10, '2026-10-01', 12000, 15000, ?)").bind(at),
      db.prepare("INSERT INTO service_lines (id, service_id, description, service_item_id) VALUES (40, 30, 'Engine oil', 20)"),
      db.prepare("INSERT INTO odometer_readings (id, vehicle_id, date, km, source, service_id) VALUES (50, 10, '2026-10-01', 12000, 'service', 30)"),
      db.prepare("INSERT INTO reminder_marks (vehicle_id, subject, due_point, level) VALUES (10, 'item:20', '2026-12-01', 1)"),
      db.prepare("INSERT INTO scan_usage (user_id, date, count) VALUES (3, '2026-11-01', 2)"),
      db.prepare("INSERT INTO categories (id, user_id, name, created_at) VALUES (60, 3, 'Detailing', ?)").bind(at),
      db.prepare("INSERT INTO reminder_devices (id, user_id, endpoint, p256dh, auth, created_at) VALUES (70, 7, 'https://push.example/1', 'k', 'a', ?)").bind(at),
      db.prepare("INSERT INTO reminder_runs (user_id, last_day) VALUES (7, '2026-11-01')"),
    ]);
    const tables = ["vehicles", "service_items", "services", "service_lines", "odometer_readings", "reminder_marks",
      "scan_usage", "categories", "reminder_devices", "reminder_runs"];
    const snapshot = async () => Object.fromEntries(await Promise.all(tables.map(async (n) => [n, await rows(`SELECT * FROM ${n}`)])));
    const children = await snapshot();

    await applyD1Migrations(db, upTo0011);

    expect(await rows("SELECT id, google_sub, email, created_at FROM users ORDER BY id")).toEqual([
      { id: 3, google_sub: "sub-a", email: "a@example.com", created_at: at },
      { id: 7, google_sub: "sub-b", email: "b@example.com", created_at: at },
    ]);
    expect(await snapshot()).toEqual(children);
    expect(await rows("PRAGMA foreign_key_check")).toEqual([]);

    // Deleting the newest Owner, with everything of theirs, doesn't free its id.
    const ownedByB = ["reminder_marks", "odometer_readings", "service_lines", "services", "service_items", "vehicles",
      "reminder_devices", "reminder_runs"];
    await db.batch([...ownedByB.map((n) => db.prepare(`DELETE FROM ${n}`)), db.prepare("DELETE FROM users WHERE id = 7")]);
    const next = await db
      .prepare("INSERT INTO users (google_sub, email, created_at) VALUES ('sub-c', 'c@example.com', ?) RETURNING id")
      .bind(at)
      .first<{ id: number }>();
    expect(next!.id).toBe(8);
  });
});
