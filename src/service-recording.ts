import {
  createService,
  type LineInput,
  MAX_NEW_SERVICES_PER_DAY,
  MAX_SERVICES_PER_VEHICLE,
  recentTwin,
  listItems,
  listOwnCategoryNames,
  receiptKeyInUse,
  type Service,
  type ServiceCap,
  serviceCapReached,
  type ServiceInput,
  type ServiceItem,
  ServicesFull,
  serviceWithReceipt,
  takePhotoUpload,
  updateService,
  type Vehicle,
} from "./db";
import { type FormErrors, isBlankRow, MAX_TEXT, type Parsed, parseCount } from "./form";
import { categoryNameProblem, isCategory, itemCategory, MAX_OWN_CATEGORIES, NEW_CATEGORY } from "./lib/categories";
import { parseDateInput } from "./lib/dates";
import { parseRM } from "./lib/money";
import { formatPartSpec, positionsFor } from "./lib/parts";
import type { VehicleType } from "./lib/templates";
import { checkOdometer } from "./odometer";
import { cleanupOrphans, deletePhoto, isOwnKey, PHOTO_LIMIT_REACHED, photoProblem, putReceipt, receiptExists } from "./receipts";
import { kmUnconfirmed, MAX_LINES, MAX_NOTES, type ServiceFormValues } from "./service-form";

/*
 * Service recording: saving a new Service, or an edit to one, from the service form's values. The rules
 * run in a fixed order: the receipt photo is settled first (a new one is stored straight away, so it
 * survives the form coming back with errors), then the values are parsed, a blank km must be confirmed,
 * and the km must fit the vehicle's other readings. Only then is anything written to the database.
 * A new Service the Owner has no room for is refused before all that, so its photo is never stored. A new photo
 * past the day's limit on uploads isn't stored either.
 */

export type RecordingDeps = {
  db: D1Database;
  bucket: R2Bucket;
  /** Runs work that needn't hold up the reply (the orphan photo sweep). */
  defer: (work: Promise<unknown>) => Promise<void>;
};

/** What the form says about its receipt photo. */
export type PhotoChoice = {
  /** The photo already attached: an earlier upload, or the Service's current photo when editing. */
  postedKey: string | null;
  /** "Remove this photo" was ticked. */
  remove: boolean;
  /** A newly chosen photo, which replaces the attached one. */
  file: File | null;
};

export type RejectReason =
  | "invalid"
  | "services_full"
  | "confirm_km"
  | "odometer_conflict"
  | "photo_too_large"
  | "photo_wrong_type"
  | "photo_expired"
  | "photo_limit";

export type RecordingOutcome =
  | { kind: "saved"; serviceId: number }
  /**
   * The same new-Service form sent again: its receipt is already on this saved Service, or (with no receipt)
   * a Service with the same date, km, total and lines was saved within the last minute.
   */
  | { kind: "duplicate"; serviceId: number; vehicleId: number }
  /** A schedule item that isn't the vehicle's, a photo key that isn't the Owner's, or a Service gone. */
  | { kind: "not_found" }
  /**
   * Nothing saved. `errors` are keyed by form field; `receiptKey` is the photo the form should keep
   * (a new one stays stored, so the owner needn't choose it again). `confirm_km` has no errors: the km is
   * blank and the owner hasn't yet confirmed saving without it.
   */
  | { kind: "rejected"; reason: RejectReason; errors: FormErrors; receiptKey: string | null };

/** An edit has no double-submit check: sending it again saves the same values again. */
export type RevisionOutcome = Exclude<RecordingOutcome, { kind: "duplicate" }>;

/** How recently a Service with the same details must have been saved to count as the same form sent again. */
export const TWIN_WINDOW_MS = 60_000;

/** Said when a cap on new Services is reached; the key is the form's heading. */
export const SERVICES_FULL: Record<ServiceCap, { services: string }> = {
  vehicle: { services: `A vehicle can have at most ${MAX_SERVICES_PER_VEHICLE} services. Delete one you no longer need first.` },
  day: { services: `You can record at most ${MAX_NEW_SERVICES_PER_DAY} services a day. Try again tomorrow.` },
};

/** Records a new Service on the Owner's vehicle. */
export async function recordService(
  deps: RecordingDeps,
  userId: number,
  vehicle: Vehicle,
  values: ServiceFormValues,
  photo: PhotoChoice,
  today: string,
): Promise<RecordingOutcome> {
  // A second tap on Save while the first was on its way still carries the receipt the first one saved.
  if (photo.postedKey !== null && isOwnKey(photo.postedKey, userId)) {
    const saved = await serviceWithReceipt(deps.db, userId, photo.postedKey);
    if (saved) return { kind: "duplicate", serviceId: saved.id, vehicleId: saved.vehicle_id };
  }
  // The same form sent again with no receipt (a retry, or back and Save again): the Service it saved,
  // when one with the same details was saved moments ago.
  const twinOf = async (s: ParsedService) => {
    const since = new Date(Date.now() - TWIN_WINDOW_MS).toISOString();
    const twin = await recentTwin(deps.db, userId, vehicle.id, s, since);
    return twin === null ? null : ({ kind: "duplicate", serviceId: twin, vehicleId: vehicle.id } as const);
  };
  const cap = await serviceCapReached(deps.db, userId, vehicle.id);
  const save = async (s: ServiceInput): Promise<RecordingOutcome> => {
    const twin = await twinOf(s);
    if (twin) return twin;
    try {
      const id = await createService(deps.db, userId, vehicle.id, s);
      return id === null ? { kind: "not_found" } : { kind: "saved", serviceId: id };
    } catch (e) {
      if (!(e instanceof ServicesFull)) throw e;
      // Other Services saved at the same moment took the last room, after this one's new photo was stored.
      if (photo.file) await deletePhoto(deps.bucket, s.receipt_key);
      // A second tap on Save can lose the last room to the first: that's the Service it saved, not a refusal.
      const saved = await twinOf(s);
      if (saved) return saved;
      // The form goes back to the photo it had before the new one.
      const receiptKey = !photo.file ? s.receipt_key : photo.remove ? null : photo.postedKey;
      return { kind: "rejected", reason: "services_full", errors: SERVICES_FULL[e.cap], receiptKey };
    }
  };
  return settle(deps, userId, vehicle, values, photo, today, null, save, cap && { errors: SERVICES_FULL[cap], twinOf });
}

/** Saves an edit to the Owner's Service; a replaced or removed photo is deleted once the edit is saved. */
export async function reviseService(
  deps: RecordingDeps,
  userId: number,
  owned: { service: Pick<Service, "id" | "receipt_key">; vehicle: Vehicle },
  values: ServiceFormValues,
  photo: PhotoChoice,
  today: string,
): Promise<RevisionOutcome> {
  const { id, receipt_key: oldKey } = owned.service;
  return settle(deps, userId, owned.vehicle, values, photo, today, owned.service, async (s) => {
    if (!(await updateService(deps.db, userId, id, s))) return { kind: "not_found" };
    if (oldKey !== s.receipt_key) await deletePhoto(deps.bucket, oldKey);
    return { kind: "saved", serviceId: id };
  });
}

type Unsaved = Extract<RecordingOutcome, { kind: "not_found" | "rejected" }>;

type ParsedService = Omit<ServiceInput, "receipt_key">;

/**
 * The pipeline both share: checks everything, in order, then calls `save`. With `full` set there's no room
 * for a new Service: nothing is stored or saved, unless `twinOf` finds this same form already was.
 */
async function settle<Saved extends RecordingOutcome>(
  deps: RecordingDeps,
  userId: number,
  vehicle: Vehicle,
  values: ServiceFormValues,
  photo: PhotoChoice,
  today: string,
  editing: Pick<Service, "id" | "receipt_key"> | null,
  save: (s: ServiceInput) => Promise<Saved>,
  full: { errors: FormErrors; twinOf: (s: ParsedService) => Promise<Saved | null> } | null = null,
): Promise<Saved | Unsaved> {
  const [items, own] = await Promise.all([listItems(deps.db, userId, vehicle.id), listOwnCategoryNames(deps.db, userId)]);
  // Tagging a line with a schedule item that isn't this vehicle's is treated like any other id that
  // isn't the user's: nothing saved.
  const itemIds = new Set(items.map((i) => String(i.id)));
  if (values.lines.some((l) => l.item !== "" && !itemIds.has(l.item))) return { kind: "not_found" };

  const attached = await attachPhoto(deps, userId, full ? { ...photo, file: null } : photo, editing?.receipt_key ?? null, today);
  if (attached.kind === "not_found") return attached;

  const parsed = parseServiceForm(values, items, today, vehicle.type, own);
  const reject = (reason: RejectReason, errors: FormErrors, receiptKey = attached.key) =>
    ({ kind: "rejected", reason, errors, receiptKey }) as const;
  if (full) {
    const twin = parsed.ok ? await full.twinOf(parsed.value) : null;
    return twin ?? reject("services_full", { ...full.errors, ...(parsed.ok ? {} : parsed.errors) });
  }
  if (attached.kind === "problem") {
    return reject(attached.reason, { photo: attached.message, ...(parsed.ok ? {} : parsed.errors) });
  }
  if (!parsed.ok) return reject("invalid", parsed.errors);
  if (kmUnconfirmed(values.service)) return reject("confirm_km", {});
  const { date, odometer_km } = parsed.value;
  const conflict =
    odometer_km !== null && (await checkOdometer(deps.db, userId, vehicle.id, date, odometer_km, editing?.id ?? null));
  if (conflict) return reject("odometer_conflict", { odometer_km: conflict });
  return save({ ...parsed.value, receipt_key: attached.key });
}

type Attached =
  | { kind: "ok"; key: string | null }
  | { kind: "not_found" }
  | { kind: "problem"; reason: RejectReason; message: string; key: string | null };

/**
 * Works out which receipt photo the Service ends up with. `remove` drops the attached one; a new file
 * replaces it and is stored straight away. A posted key that isn't the Service's current photo must be
 * the Owner's own unsaved upload: not anyone else's photo and not one another Service already uses.
 */
async function attachPhoto(
  deps: RecordingDeps,
  userId: number,
  photo: PhotoChoice,
  currentKey: string | null,
  today: string,
): Promise<Attached> {
  let key = photo.postedKey;
  const isCurrent = key !== null && key === currentKey;
  if (key !== null && !isCurrent && (!isOwnKey(key, userId) || (await receiptKeyInUse(deps.db, key)))) {
    return { kind: "not_found" };
  }
  if (photo.remove) key = null;

  if (photo.file) {
    const problem = photoProblem(photo.file);
    if (problem) {
      const reason = problem.status === 413 ? "photo_too_large" : "photo_wrong_type";
      return { kind: "problem", reason, message: problem.message, key };
    }
    // Counted before it's stored: a form that comes back with errors leaves its photo in storage too.
    if (!(await takePhotoUpload(deps.db, userId, today))) {
      return { kind: "problem", reason: "photo_limit", message: PHOTO_LIMIT_REACHED, key };
    }
    key = await putReceipt(deps.bucket, userId, photo.file);
    await deps.defer(cleanupOrphans(deps.bucket, deps.db));
  } else if (key !== null && !isCurrent && !(await receiptExists(deps.bucket, key))) {
    return { kind: "problem", reason: "photo_expired", message: "The attached photo has expired. Please attach it again.", key: null };
  }
  return { kind: "ok", key };
}

const AMOUNT_HINT = "must be an amount like 85 or RM 1,234.50.";

/**
 * Blank line rows are dropped. Item ids are already known to be the vehicle's. A line tagged with a
 * schedule item but no description takes the item's name. A blank total becomes the sum of the line
 * costs. Any past date is fine; future ones aren't.
 * A line's category is a built-in one, one of `ownCategories`, or a new one named on the line; lines
 * naming the same new one (ignoring case) share it.
 */
function parseServiceForm(
  { service: v, lines: rows }: ServiceFormValues,
  items: ServiceItem[],
  today: string,
  vehicleType: VehicleType,
  ownCategories: readonly string[],
): Parsed<ParsedService> {
  const errors: FormErrors = {};

  const date = v.date === "" ? null : parseDateInput(v.date);
  if (v.date === "") errors.date = "Enter the service date.";
  else if (date === null) errors.date = "The service date isn't a valid date.";
  else if (date > today) errors.date = "The service date can't be in the future.";

  // A blank km parses as none; whether the owner confirmed that is the pipeline's step after this.
  const km = parseCount(v.odometer_km, 0, 10_000_000);
  if (km === undefined) errors.odometer_km = "The odometer reading must be a whole number of km.";
  if (v.workshop.length > MAX_TEXT) errors.workshop = `Workshop: keep it to ${MAX_TEXT} characters.`;
  if (v.notes.length > MAX_NOTES) errors.notes = `Notes: keep them to ${MAX_NOTES} characters.`;

  const lines: LineInput[] = [];
  // New categories named so far, by lowercased name.
  const newCategories = new Map<string, string>();
  // The lines naming them: having no room for them all is reported on the first.
  const newCategoryLines: { field: string; label: string }[] = [];
  rows.forEach((r, n) => {
    if (isBlankRow(r)) return;
    const key = (f: string) => `line.${n}.${f}`;
    const itemId = r.item === "" ? null : Number(r.item);
    const item = items.find((i) => i.id === itemId);
    const description = r.description || item?.name || "";
    const tooLong = r.description.length > MAX_TEXT;
    const label = tooLong ? `Line ${n + 1}` : description || `Line ${n + 1}`;
    if (!description) errors[key("description")] = `${label}: describe the work or part.`;
    if (tooLong) errors[key("description")] = `${label}: keep the work or part to ${MAX_TEXT} characters.`;
    if (r.brand.length > MAX_TEXT) errors[key("brand")] = `${label}: keep the brand to ${MAX_TEXT} characters.`;
    if (r.spec.length > MAX_TEXT) errors[key("spec")] = `${label}: keep the spec to ${MAX_TEXT} characters.`;
    const cost = r.cost === "" ? null : parseRM(r.cost);
    if (r.cost !== "" && cost === null) errors[key("cost")] = `${label}: cost ${AMOUNT_HINT}`;
    const warranty = r.warranty_until === "" ? null : parseDateInput(r.warranty_until);
    if (r.warranty_until !== "" && warranty === null) errors[key("warranty_until")] = `${label}: warranty until isn't a valid date.`;
    if (r.position !== "" && !positionsFor(vehicleType).includes(r.position)) {
      errors[key("position")] = `${label}: choose a position from the list.`;
    }
    let category: string | null = null;
    if (r.category === NEW_CATEGORY) {
      const same = newCategories.get(r.new_category.toLowerCase());
      const problem = same ? null : categoryNameProblem(r.new_category, ownCategories);
      if (problem) errors[key("new_category")] = `${label}: ${problem}`;
      else {
        category = same ?? r.new_category;
        newCategoryLines.push({ field: key("new_category"), label });
        newCategories.set(r.new_category.toLowerCase(), category);
      }
    } else if (isCategory(r.category) || ownCategories.includes(r.category)) {
      category = r.category;
    } else if (r.category !== "") {
      errors[key("category")] = `${label}: choose a category from the list.`;
    }
    lines.push({
      description,
      cost_sen: cost,
      service_item_id: item ? item.id : null,
      part_brand: r.brand || null,
      part_spec: formatPartSpec(r.spec) || null,
      part_position: r.position || null,
      warranty_until: warranty,
      // A line resetting a reminder takes the item's category unless the owner chose one.
      category: category ?? (item && itemCategory(item.name)) ?? null,
    });
  });
  const [firstNew] = newCategoryLines;
  if (firstNew && ownCategories.length + newCategories.size > MAX_OWN_CATEGORIES) {
    errors[firstNew.field] = `${firstNew.label}: you can have at most ${MAX_OWN_CATEGORIES} categories of your own.`;
  }
  if (lines.length > MAX_LINES) errors.lines = `A service can have at most ${MAX_LINES} lines.`;

  const total = v.total === "" ? lines.reduce((sum, l) => sum + (l.cost_sen ?? 0), 0) : parseRM(v.total);
  if (total === null) errors.total = `Total ${AMOUNT_HINT}`;

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    value: {
      date: date!,
      odometer_km: km ?? null,
      workshop: v.workshop,
      total_sen: total!,
      notes: v.notes,
      lines,
      new_categories: [...newCategories.values()],
    },
  };
}
