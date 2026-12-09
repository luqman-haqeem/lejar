// The first-run question "When was the oil last changed?": its rough choices, and the Schedule items
// the answer sets a Baseline on. Pure, with "today" passed in.

import { addDays, addMonths } from "./dates";
import type { ScheduleItem } from "./due";

/** The rough choices, each saved as the middle of its range; "Over a year ago" as 12 months ago. */
export const OIL_CHOICES = [
  { key: "1m", label: "Within the last month", months: 0, days: 15 },
  { key: "3m", label: "1–3 months ago", months: 2, days: 0 },
  { key: "6m", label: "3–6 months ago", months: 4, days: 15 },
  { key: "12m", label: "6–12 months ago", months: 9, days: 0 },
  { key: "1y", label: "Over a year ago", months: 12, days: 0 },
] as const;

/** "Not sure, skip": no date, though a km typed alongside still counts. */
export const OIL_UNSURE = "unsure";

/**
 * The Baseline date for a choice key, null for "Not sure" (or anything unrecognised), so an odd post
 * can't set a date.
 */
export function oilChoiceDate(key: string, today: string): string | null {
  const choice = OIL_CHOICES.find((c) => c.key === key);
  return choice ? addDays(addMonths(today, -choice.months), -choice.days) : null;
}

/**
 * The items an oil answer sets: Engine oil, and Oil filter when it's changed on the same interval
 * (a car's usually is; a motorbike's isn't). Empty when the vehicle has no Engine oil item.
 */
export function oilItems<T extends ScheduleItem>(items: T[]): T[] {
  const oil = items.find((i) => i.name === "Engine oil");
  if (!oil) return [];
  const filter = items.find(
    (i) => i.name === "Oil filter" && i.interval_km === oil.interval_km && i.interval_months === oil.interval_months,
  );
  return filter ? [oil, filter] : [oil];
}
