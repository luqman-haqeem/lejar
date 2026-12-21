import { type Body, parseCount } from "./form";
import { parseDateInput } from "./lib/dates";
import { parseRM } from "./lib/money";
import { lineRemoved, MAX_LINES, type ServiceFormValues } from "./service-form";

// How often a receipt scan was right: the service form a scan opens carries what the scan filled in,
// in the hidden `scan_prefill` field, and saving it as a new Service compares that with what's saved.
// Only the counts leave the Worker (ADR 0002), never the values.

const SERVICE = ["date", "odometer_km", "workshop", "total"] as const;
type ServiceField = (typeof SERVICE)[number];

/** A scanned line's description and cost, as the form shows them. */
type ScannedLine = { description: string; cost: string };

/**
 * What the scan filled in: the visit's fields and each scanned line's description and cost (blank if
 * the scan didn't fill it), the number of fields it couldn't read, and the prefilled fields of scanned
 * lines removed in an earlier submit of this form (so they still count as changed).
 */
export type ScanPrefill = {
  service: Record<ServiceField, string>;
  lines: ScannedLine[];
  unread: number;
  removed: number;
};

export type ScanAccuracy = { fields_prefilled: number; fields_changed: number; fields_left_blank: number };

export const SCAN_PREFILL_FIELD = "scan_prefill";

export function scanPrefillOf(values: ServiceFormValues, unread: readonly string[]): ScanPrefill {
  const { date, odometer_km, workshop, total } = values.service;
  return {
    service: { date, odometer_km, workshop, total },
    lines: values.lines.map((l) => ({ description: l.description, cost: l.cost })),
    unread: unread.length,
    removed: 0,
  };
}

export const encodeScanPrefill = (p: ScanPrefill) => JSON.stringify(p);

const isStr = (v: unknown): v is string => typeof v === "string" && v.length <= 1000;
const isCount = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 10_000;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** The posted `scan_prefill`, or null when it's missing or isn't one this app wrote: the form was typed. */
export function readScanPrefill(body: Body): ScanPrefill | null {
  const raw = body[SCAN_PREFILL_FIELD];
  if (typeof raw !== "string" || raw === "") return null;
  let p: unknown;
  try {
    p = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isObj(p) || !isObj(p.service) || !Array.isArray(p.lines) || !isCount(p.unread) || !isCount(p.removed)) return null;
  const service = p.service;
  if (!SERVICE.every((f) => isStr(service[f]))) return null;
  if (p.lines.length > MAX_LINES) return null;
  if (!p.lines.every((l) => isObj(l) && isStr(l.description) && isStr(l.cost))) return null;
  return {
    service: Object.fromEntries(SERVICE.map((f) => [f, service[f]])) as ScanPrefill["service"],
    lines: (p.lines as ScannedLine[]).map((l) => ({ description: l.description, cost: l.cost })),
    unread: p.unread,
    removed: p.removed,
  };
}

const posted = (body: Body, key: string): string | null => {
  const v = body[key];
  return typeof v === "string" ? v.trim() : null;
};

/** The same value however it was typed: "245" and "245.00", "52,310" and "52310". */
function same(field: ServiceField | "description" | "cost", before: string, after: string): boolean {
  const norm = (v: string): string => {
    if (v === "") return "";
    if (field === "date") return parseDateInput(v) ?? v;
    if (field === "odometer_km") return String(parseCount(v, 0, Number.MAX_SAFE_INTEGER) ?? v);
    if (field === "total" || field === "cost") return String(parseRM(v) ?? v);
    return v;
  };
  return norm(before) === norm(after);
}

const filled = (l: ScannedLine) => (l.description ? 1 : 0) + (l.cost ? 1 : 0);

/** A scanned line's posted row, or null when the owner removed it. Scanned lines are rows 0, 1, … in order. */
function postedLine(body: Body, n: number): ScannedLine | null {
  const description = posted(body, `line.${n}.description`);
  const cost = posted(body, `line.${n}.cost`);
  if (description === null || cost === null || lineRemoved(body, n)) return null;
  return { description, cost };
}

/**
 * Counts for `service saved`: fields the scan filled in, how many were saved different (all of a
 * removed scanned line's), and how many it couldn't read. Lines the owner added aren't counted.
 */
export function scanAccuracy(p: ScanPrefill, body: Body): ScanAccuracy {
  let prefilled = p.removed;
  let changed = p.removed;
  for (const f of SERVICE) {
    if (p.service[f] === "") continue;
    prefilled++;
    if (!same(f, p.service[f], posted(body, f) ?? "")) changed++;
  }
  p.lines.forEach((scanned, n) => {
    prefilled += filled(scanned);
    const now = postedLine(body, n);
    if (now === null) changed += filled(scanned);
    else {
      if (scanned.description && !same("description", scanned.description, now.description)) changed++;
      if (scanned.cost && !same("cost", scanned.cost, now.cost)) changed++;
    }
  });
  return { fields_prefilled: prefilled, fields_changed: changed, fields_left_blank: p.unread };
}

/**
 * The prefill for the form shown again after a submit with errors, where removed lines are gone and the
 * rest numbered from 0: removed scanned lines leave the list, their prefilled fields kept in `removed`.
 */
export function carryScanPrefill(p: ScanPrefill, body: Body): ScanPrefill {
  const kept: ScannedLine[] = [];
  let removed = p.removed;
  p.lines.forEach((l, n) => {
    if (postedLine(body, n) === null) removed += filled(l);
    else kept.push(l);
  });
  return { ...p, lines: kept, removed };
}
