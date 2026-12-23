import { listItems, listOwnCategoryNames, type Reading, type ServiceItem, type ServiceWithLines, type Vehicle } from "./db";
import { type Body, readFields, readRows, toField } from "./form";
import { itemCategory, suggestCategory } from "./lib/categories";
import { positionsFor } from "./lib/parts";
import type { VehicleType } from "./lib/templates";
import { suggestItem } from "./lib/matchItems";
import { fmtRM } from "./lib/money";
import { hintReadings } from "./odometer";
import type { ScanResult } from "./openrouter";

// The service form posts the visit's fields by name, and its lines as "line.<n>.<field>".

// "no_km" is "1" once the owner has confirmed the visit has no Odometer reading.
export const SERVICE_FIELDS = ["date", "odometer_km", "workshop", "total", "notes", "no_km"] as const;
// "new_category" is the name typed after choosing "New category…" as the line's category.
export const LINE_FIELDS = ["description", "cost", "item", "brand", "spec", "position", "warranty_until", "category", "new_category"] as const;
export const MAX_LINES = 50;
export const MAX_NOTES = 2000;

export type ServiceValues = Record<(typeof SERVICE_FIELDS)[number], string>;
export type LineValues = Record<(typeof LINE_FIELDS)[number], string>;
export type ServiceFormValues = { service: ServiceValues; lines: LineValues[] };

/** A line ticked "Remove this line". The box posts "1", but any value counts. */
const isRemoved = (remove: string) => remove !== "";

/** Whether posted line `n` was ticked "Remove this line": the one rule both the form and scan accuracy use. */
export const lineRemoved = (body: Body, n: number) => isRemoved(readFields(body, ["remove"], [], `line.${n}.`).remove);

/** Lines ticked "Remove line" are dropped here, so they're never checked, saved or shown again. */
export function readServiceForm(body: Body): ServiceFormValues {
  const lines = readRows(body, "line", [...LINE_FIELDS, "remove"], ["warranty_until"])
    .filter((r) => !isRemoved(r.remove))
    .map(({ remove: _, ...line }) => line);
  return { service: readFields(body, SERVICE_FIELDS, ["date"]), lines };
}

export function blankServiceForm(workshop = ""): ServiceFormValues {
  return { service: { date: "", odometer_km: "", workshop, total: "", notes: "", no_km: "" }, lines: [] };
}

/**
 * The service form prefilled from a receipt scan: each line tagged with its suggested schedule item
 * and category.
 * `unread` lists the fields the scan couldn't read, to highlight.
 */
export function scanFormValues(
  scan: ScanResult,
  items: ServiceItem[],
  vehicleType: VehicleType,
): { values: ServiceFormValues; unread: string[] } {
  const unread: string[] = [];
  const field = <T,>(name: string, v: T | null, show: (v: T) => string) => {
    if (v === null) unread.push(name);
    return v === null ? "" : show(v);
  };
  const service = {
    date: field("date", scan.date, String),
    odometer_km: field("odometer_km", scan.odometer_km, String),
    workshop: field("workshop", scan.workshop, String),
    total: field("total", scan.total_sen, amount),
    notes: "",
    no_km: "",
  };
  const lines = scan.lines.map((l, n) => {
    const item = items.find((i) => i.id === suggestItem(l.description, items));
    return {
      description: l.description,
      cost: field(`line.${n}.cost`, l.cost_sen, amount),
      item: toField(item?.id ?? null),
      // Part details aren't highlighted when unread: most lines have none.
      brand: l.part?.brand ?? "",
      spec: l.part?.spec ?? "",
      position: l.part?.position && positionsFor(vehicleType).includes(l.part.position) ? l.part.position : "",
      warranty_until: l.part?.warranty_until ?? "",
      // The suggested reminder's category, else keywords; the owner reviews it before saving.
      // Only built-in categories are suggested, never the owner's own.
      category: (item && itemCategory(item.name)) ?? suggestCategory(l.description) ?? "",
      new_category: "",
    };
  });
  return { values: { service, lines }, unread };
}

/** Money is shown without the "RM" in inputs, which already say "RM". */
const amount = (sen: number | null) => (sen === null ? "" : fmtRM(sen).slice(3));

export function serviceFormValuesOf(s: ServiceWithLines): ServiceFormValues {
  return {
    service: {
      date: s.date,
      odometer_km: toField(s.odometer_km),
      workshop: s.workshop,
      total: amount(s.total_sen),
      notes: s.notes,
      // A Service already saved with no km saves again without asking.
      no_km: s.odometer_km === null ? "1" : "",
    },
    lines: s.lines.map((l) => ({
      description: l.description,
      cost: amount(l.cost_sen),
      item: toField(l.service_item_id),
      brand: l.part_brand ?? "",
      spec: l.part_spec ?? "",
      position: l.part_position ?? "",
      warranty_until: l.warranty_until ?? "",
      category: l.category ?? "",
      new_category: "",
    })),
  };
}

/**
 * True when the km is blank and the owner hasn't yet confirmed saving without it: the form goes back
 * in its "warned" state instead of saving.
 */
export const kmUnconfirmed = (v: ServiceValues) => v.odometer_km === "" && v.no_km !== "1";

/** What the service form shows besides its values: the vehicle's schedule, the Owner's own Categories and the readings for the km hint. */
export type ServiceFormContext = { items: ServiceItem[]; ownCategories: string[]; readings: Reading[] };

/**
 * Loads the service form's context. `editingId` leaves that Service's own reading out of the hint, as the
 * odometer conflict check does.
 */
export async function serviceFormContext(
  db: D1Database,
  userId: number,
  vehicle: Pick<Vehicle, "id">,
  editingId: number | null = null,
): Promise<ServiceFormContext> {
  const [items, ownCategories, readings] = await Promise.all([
    listItems(db, userId, vehicle.id),
    listOwnCategoryNames(db, userId),
    hintReadings(db, userId, vehicle.id, editingId),
  ]);
  return { items, ownCategories, readings };
}
