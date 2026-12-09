import { findOdometerConflict, listReadings, type Reading } from "./db";
import { fmtDate } from "./lib/dates";
import type { KmReading } from "./lib/due";
import { fmtKm } from "./lib/km";

/**
 * Null when `km` on `date` fits the vehicle's other readings, otherwise a message naming the nearest
 * reading it contradicts. `excludeServiceId` skips a service's own reading when it's being edited.
 */
export async function checkOdometer(
  db: D1Database,
  userId: number,
  vehicleId: number,
  date: string,
  km: number,
  excludeServiceId: number | null = null,
): Promise<string | null> {
  const conflict = await findOdometerConflict(db, userId, vehicleId, date, km, excludeServiceId);
  return conflict && `Odometer ${fmtKm(km)} conflicts with ${fmtDate(conflict.date)} reading of ${fmtKm(conflict.km)}`;
}

/**
 * The vehicle's Odometer readings the hint on the service form is built from: all of them, less the
 * edited Service's own (the same readings the conflict check compares against).
 */
export async function hintReadings(
  db: D1Database,
  userId: number,
  vehicleId: number,
  excludeServiceId: number | null = null,
): Promise<Reading[]> {
  const readings = await listReadings(db, userId, vehicleId);
  return readings.filter((r) => excludeServiceId === null || r.service_id !== excludeServiceId);
}

/**
 * A Baseline km is a km already passed, so it can't be above the latest Odometer reading. Null when it
 * fits, or when there's no reading to compare with; otherwise what's wrong, to follow an item's name.
 */
export function baselineKmProblem(readings: KmReading[], km: number): string | null {
  const latest = readings.reduce<KmReading | null>(
    (best, r) => (best === null || r.date > best.date || (r.date === best.date && r.km > best.km) ? r : best),
    null,
  );
  return latest && km > latest.km
    ? `last done km can't be above the latest odometer reading (${fmtKm(latest.km)}).`
    : null;
}
