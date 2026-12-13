// The vehicle's Tyres card: the latest Fitted tyre at each position, worked out from its Tyres
// Service lines (see GLOSSARY.md). Pure, with "today" passed in.

import type { CategoryLine } from "../db";
import { addMonths, daysBetween } from "./dates";
import type { VehicleType } from "./templates";

export type TyreLine = Pick<
  CategoryLine,
  "id" | "service_id" | "sort" | "date" | "odometer_km" | "part_brand" | "part_spec" | "part_position"
>;

export interface FittedTyre {
  brand: string | null;
  size: string | null;
  date: string;
  /** How long ago it was fitted, such as "5 months ago". */
  ago: string;
  /** The km at fitting: null when its Service has no Odometer reading. */
  km: number | null;
  /** The km since fitting, from the estimated current km: null without either. */
  kmSince: number | null;
}

export interface TyreRow {
  position: string;
  /** The latest Fitted tyre here, or null when none is recorded. */
  fitted: FittedTyre | null;
}

export interface TyreCard {
  rows: TyreRow[];
  /** Tyres with a brand or size but no position, which the card can't place. */
  unpositioned: number;
}

const CAR_ROWS: Record<string, readonly string[]> = {
  All: ["Front left", "Front right", "Rear left", "Rear right"],
  Front: ["Front left", "Front right"],
  Rear: ["Rear left", "Rear right"],
  "Front left": ["Front left"],
  "Front right": ["Front right"],
  "Rear left": ["Rear left"],
  "Rear right": ["Rear right"],
};

// A motorbike has no left and right, but a line saved with one still counts toward that end.
const MOTORBIKE_ROWS: Record<string, readonly string[]> = {
  All: ["Front", "Rear"],
  Front: ["Front"],
  Rear: ["Rear"],
  "Front left": ["Front"],
  "Front right": ["Front"],
  "Rear left": ["Rear"],
  "Rear right": ["Rear"],
};

export function tyreCard(type: VehicleType, lines: TyreLine[], estKm: number | null, today: string): TyreCard | null {
  const rowsAt = type === "motorbike" ? MOTORBIKE_ROWS : CAR_ROWS;
  const positions = rowsAt.All;
  const fitted = new Map<string, FittedTyre>();
  // Oldest first, so a later tyre at a position replaces an earlier one. On the same date this is the
  // reverse of the history's order: the Service at the higher km wins (one without km counts lowest),
  // then the one logged later, and within a Service its later line.
  const km = (l: TyreLine) => l.odometer_km ?? -1;
  const oldestFirst = [...lines].sort(
    (a, b) =>
      a.date.localeCompare(b.date) || km(a) - km(b) || a.service_id - b.service_id || a.sort - b.sort || a.id - b.id,
  );
  let unpositioned = 0;
  for (const l of oldestFirst) {
    // A line with no brand or size (an alignment, a puncture repair) fitted no tyre.
    if (!l.part_brand && !l.part_spec) continue;
    // No position, or one the vehicle has no row for: the hint asks the owner to set one.
    const at = rowsAt[l.part_position ?? ""];
    if (!at) unpositioned++;
    for (const p of at ?? []) {
      fitted.set(p, {
        brand: l.part_brand,
        size: l.part_spec,
        date: l.date,
        ago: timeAgo(l.date, today),
        km: l.odometer_km,
        kmSince: l.odometer_km !== null && estKm !== null ? Math.max(0, estKm - l.odometer_km) : null,
      });
    }
  }
  if (fitted.size === 0) return null;
  return { rows: positions.map((position) => ({ position, fitted: fitted.get(position) ?? null })), unpositioned };
}

const count = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"}`;

/** "today", "24 days ago", "5 months ago" or "2 years 6 months ago": whole units, rounded down. */
function timeAgo(date: string, today: string): string {
  const [fy, fm] = date.split("-").map(Number);
  const [ty, tm] = today.split("-").map(Number);
  let months = (ty - fy) * 12 + (tm - fm);
  if (addMonths(date, months) > today) months--;
  if (months < 1) {
    const days = daysBetween(date, today);
    return days < 1 ? "today" : `${count(days, "day")} ago`;
  }
  const years = Math.floor(months / 12);
  const rest = months % 12;
  return `${[years > 0 && count(years, "year"), rest > 0 && count(rest, "month")].filter(Boolean).join(" ")} ago`;
}
