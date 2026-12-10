// What a Reminder tells. Each Schedule item and Renewal keeps a mark: its Due point and the most urgent Due status
// the owner has already seen or been told for it. A run tells only a status more urgent than the mark.

import { dashboardData, type DashboardVehicle } from "./db";
import { todayKL } from "./lib/dates";
import {
  estimateKm,
  expiryStatus,
  type ItemDue,
  itemDue,
  type KmReading,
  odometerStale,
  SOON_KM,
} from "./lib/due";
import { fmtKm } from "./lib/km";
import type { VehicleType } from "./lib/templates";

/** A status a Reminder can tell. Last call is for Renewals only. */
export type ToldStatus = "soon" | "last_call" | "overdue";

export type ToldLine = {
  vehicleId: number;
  vehicleName: string;
  thing: string;
  status: ToldStatus;
  /** What the Reminder says about it, e.g. "Road tax expires in 3 days". */
  text: string;
};

/** One day's Reminder, as a push notification: opens `url` when tapped. */
export type Reminder = { title: string; body: string; url: string };

/** A Renewal's Last call: this many days before it lapses. */
export const LAST_CALL_DAYS = 3;

const LEVEL = { ok: 0, soon: 1, last_call: 2, overdue: 3 } as const;
type Level = (typeof LEVEL)[keyof typeof LEVEL];
const STATUS_OF: Record<Level, ToldStatus | null> = { 0: null, 1: "soon", 2: "last_call", 3: "overdue" };

/** Something that falls due on a vehicle, as of `today`. */
type Subject = { key: string; thing: string; duePoint: string; level: Level; text: string };

const days = (n: number) => (n === 1 ? "1 day" : `${n} days`);

const SHORT_DATE = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
/** "12 Oct" */
const shortDate = (iso: string) => SHORT_DATE.format(new Date(`${iso}T00:00:00Z`));

/**
 * "Engine oil overdue", "Drive chain due soon, about 200 km left". When the km estimate put it there and the
 * latest reading is stale, names that reading: "(from your 12 Oct reading)".
 */
function itemText(name: string, due: ItemDue, type: VehicleType, readings: KmReading[], today: string): string {
  const overdue = due.status === "overdue";
  const byKm = due.kmLeft !== null && due.kmLeft <= (overdue ? 0 : SOON_KM[type]);
  let text = overdue ? `${name} overdue` : `${name} due soon`;
  if (byKm && !overdue) text += `, about ${fmtKm(due.kmLeft!)} left`;
  if (byKm && odometerStale(readings, today)) {
    const latest = readings.reduce((max, r) => (r.date > max ? r.date : max), readings[0].date);
    text += ` (from your ${shortDate(latest)} reading)`;
  }
  return text;
}

function subjectsOf({ vehicle, items, lastDone, readings }: DashboardVehicle, today: string): Subject[] {
  const subjects: Subject[] = [];
  const estKm = estimateKm(readings, today);
  for (const item of items) {
    const due = itemDue(item, lastDone.get(item.id) ?? null, estKm, vehicle.type, today, readings);
    // Unknown is never told, and leaves the mark as it was.
    if (due.status === "unknown") continue;
    subjects.push({
      key: `item:${item.id}`,
      thing: item.name,
      duePoint: `${due.dueDate ?? ""}|${due.dueKm ?? ""}`,
      level: LEVEL[due.status],
      text: itemText(item.name, due, vehicle.type, readings, today),
    });
  }
  const renewals = [
    ["roadtax", "Road tax", vehicle.roadtax_expiry],
    ["insurance", "Insurance", vehicle.insurance_expiry],
  ] as const;
  for (const [key, thing, expiry] of renewals) {
    const s = expiryStatus(expiry, today);
    if (s.status === "unset") continue;
    const lastCall = s.status === "soon" && s.daysLeft <= LAST_CALL_DAYS;
    const text = s.status === "overdue" ? `${thing} overdue` : `${thing} expires in ${days(s.daysLeft)}`;
    subjects.push({ key, thing, duePoint: s.date, level: lastCall ? LEVEL.last_call : LEVEL[s.status], text });
  }
  return subjects;
}

type Mark = { vehicle_id: number; subject: string; due_point: string; level: Level };

async function loadMarks(db: D1Database, userId: number): Promise<Map<string, Mark>> {
  const { results } = await db
    .prepare(
      `SELECT m.* FROM reminder_marks m JOIN vehicles v ON v.id = m.vehicle_id WHERE v.user_id = ?`,
    )
    .bind(userId)
    .all<Mark>();
  return new Map(results.map((m) => [`${m.vehicle_id}/${m.subject}`, m]));
}

const saveMark = (db: D1Database, vehicleId: number, s: Subject) =>
  db
    .prepare(
      `INSERT INTO reminder_marks (vehicle_id, subject, due_point, level) VALUES (?, ?, ?, ?)
       ON CONFLICT (vehicle_id, subject) DO UPDATE SET due_point = excluded.due_point, level = excluded.level`,
    )
    .bind(vehicleId, s.key, s.duePoint, s.level);

/** Turning reminders on: everything showing now counts as seen, so none of it is told. */
export async function turnOnReminders(db: D1Database, userId: number, today: string): Promise<void> {
  const { vehicles } = await dashboardData(db, userId);
  const writes = vehicles.flatMap((v) => subjectsOf(v, today).map((s) => saveMark(db, v.vehicle.id, s)));
  if (writes.length) await db.batch(writes);
}

/**
 * After the owner saves something: any Due point that changed (a new expiry date, a Service that reset an item, a
 * schedule edit) gets a fresh mark at the status showing now, which the owner saw as they saved it.
 */
export async function markSeen(db: D1Database, userId: number, today: string): Promise<void> {
  const [{ vehicles }, marks] = await Promise.all([dashboardData(db, userId), loadMarks(db, userId)]);
  const writes = vehicles.flatMap((v) =>
    subjectsOf(v, today)
      .filter((s) => marks.get(`${v.vehicle.id}/${s.key}`)?.due_point !== s.duePoint)
      .map((s) => saveMark(db, v.vehicle.id, s)),
  );
  if (writes.length) await db.batch(writes);
}

/**
 * The lines today's Reminder would tell this owner, and `record()` to mark them told. Recording is separate so a
 * Reminder that fails to send is told again by the next run.
 */
async function whatToTell(db: D1Database, userId: number, today: string) {
  const [{ vehicles }, marks] = await Promise.all([dashboardData(db, userId), loadMarks(db, userId)]);
  const lines: ToldLine[] = [];
  const writes: D1PreparedStatement[] = [];
  for (const v of vehicles) {
    for (const s of subjectsOf(v, today)) {
      const mark = marks.get(`${v.vehicle.id}/${s.key}`);
      if (mark && mark.due_point === s.duePoint && s.level <= mark.level) continue;
      writes.push(saveMark(db, v.vehicle.id, s));
      const status = STATUS_OF[s.level];
      if (mark && mark.due_point === s.duePoint && status)
        lines.push({ vehicleId: v.vehicle.id, vehicleName: v.vehicle.name, thing: s.thing, status, text: s.text });
    }
  }
  const record = async () => {
    if (writes.length) await db.batch(writes);
  };
  return { lines, record };
}

/** The lines today's Reminder tells this owner, recording them as told. */
export async function remindersFor(db: D1Database, userId: number, today: string): Promise<ToldLine[]> {
  const { lines, record } = await whatToTell(db, userId, today);
  await record();
  return lines;
}

const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/** One thing opens its vehicle on the dashboard; several are listed one per line and open the dashboard. */
export function reminderMessage(lines: ToldLine[]): Reminder {
  if (lines.length === 1) {
    const [l] = lines;
    return { title: `${l.vehicleName}: ${lowerFirst(l.text)}`, body: "", url: `/#vehicle-${l.vehicleId}` };
  }
  return {
    title: `${lines.length} things due on your vehicles`,
    body: lines.map((l) => `${l.vehicleName} · ${l.text}`).join("\n"),
    url: "/",
  };
}

/**
 * Owners one run handles. The Free plan allows a cron run 10 ms of CPU and 50 subrequests, and each push costs about
 * 1.5 ms to encrypt and sign; the morning's runs (wrangler.jsonc) share the owners out. The PostHog purge runs in the
 * same cron run and takes up to 10 of the subrequests (PURGES_PER_RUN), leaving Reminders about 40.
 */
export const OWNERS_PER_RUN = 4;

/**
 * One of the morning's runs: takes owners with reminders on not yet handled today and tells each what changed, in one
 * Reminder sent to all their devices. An owner whose send fails still counts as handled today, so a broken device
 * can't use up every run; nothing was recorded as told, so tomorrow tells it again.
 */
export async function runReminders(
  db: D1Database,
  now: Date,
  send: (userId: number, reminder: Reminder) => Promise<void>,
  ownersPerRun = OWNERS_PER_RUN,
): Promise<void> {
  const today = todayKL(now);
  const { results } = await db
    .prepare(
      `SELECT DISTINCT d.user_id FROM reminder_devices d LEFT JOIN reminder_runs r ON r.user_id = d.user_id
       WHERE r.last_day IS NULL OR r.last_day <> ? ORDER BY d.user_id LIMIT ?`,
    )
    .bind(today, ownersPerRun)
    .all<{ user_id: number }>();
  for (const { user_id } of results) {
    try {
      const { lines, record } = await whatToTell(db, user_id, today);
      if (lines.length) await send(user_id, reminderMessage(lines));
      await record();
    } catch (err) {
      console.error(`reminders: owner ${user_id}`, err);
    }
    await db
      .prepare(
        `INSERT INTO reminder_runs (user_id, last_day) VALUES (?, ?)
         ON CONFLICT (user_id) DO UPDATE SET last_day = excluded.last_day`,
      )
      .bind(user_id, today)
      .run();
  }
}
