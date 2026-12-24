import type { Context } from "hono";
import { Hono } from "hono";
import type { AppEnv } from "./app-types";
import { seesDue } from "./sees-due";
import { idOf, notFound } from "./http";
import { deleteService, getService, getVehicle, listItems, type Vehicle } from "./db";
import type { Body } from "./form";
import { track } from "./analytics";
import { inBackground } from "./background";
import { carryScanPrefill, readScanPrefill, scanAccuracy } from "./scan-accuracy";
import { deletePhoto, uploadTooLarge } from "./receipts";
import { blankServiceForm, kmUnconfirmed, readServiceForm, serviceFormContext, serviceFormValuesOf } from "./service-form";
import {
  type PhotoChoice,
  type RecordingDeps,
  type RecordingOutcome,
  type RejectReason,
  recordService,
  reviseService,
} from "./service-recording";
import { PhotoTooLarge } from "./views/PhotoTooLarge";
import { ServiceForm, type ServiceFormMode } from "./views/ServiceForm";
import { ServiceView } from "./views/ServiceView";


/** The user's service from the :id param, with its vehicle; null if it isn't theirs. */
async function ownedService(c: Context<AppEnv>) {
  const userId = c.get("userId");
  const service = await getService(c.env.DB, userId, Number(c.req.param("id")));
  const vehicle = service && (await getVehicle(c.env.DB, userId, service.vehicle_id));
  return service && vehicle ? { service, vehicle } : null;
}

const recordingDeps = (c: Context<AppEnv>): RecordingDeps => ({
  db: c.env.DB,
  bucket: c.env.RECEIPTS,
  defer: (work) => inBackground(c, work),
});

/** The photo fields of a posted service form. */
function photoChoice(body: Body): PhotoChoice {
  const posted = typeof body.receipt_key === "string" ? body.receipt_key.trim() : "";
  return {
    postedKey: posted === "" ? null : posted,
    remove: body.remove_photo === "1",
    file: body.photo instanceof File && body.photo.size > 0 ? body.photo : null,
  };
}

const STATUS: Record<RejectReason, 200 | 400 | 413 | 415 | 422> = {
  invalid: 400,
  services_full: 400,
  confirm_km: 200,
  odometer_conflict: 422,
  photo_too_large: 413,
  photo_wrong_type: 415,
  photo_expired: 400,
};

/**
 * Answers a recording that wasn't saved: 404, or the form again keeping what was typed (and the photo).
 * A blank km not yet confirmed comes back "warned": the next press of the same button saves without it.
 */
async function unsaved(
  c: Context<AppEnv>,
  body: Body,
  vehicle: Vehicle,
  mode: ServiceFormMode,
  outcome: Exclude<RecordingOutcome, { kind: "saved" | "duplicate" }>,
): Promise<Response> {
  if (outcome.kind === "not_found") return notFound(c);
  const values = readServiceForm(body);
  const warnNoKm = kmUnconfirmed(values.service);
  const scanned = mode.kind === "new" ? readScanPrefill(body) : null;
  const editing = mode.kind === "edit" ? mode.serviceId : null;
  const context = await serviceFormContext(c.env.DB, c.get("userId"), vehicle, editing);
  return c.html(
    <ServiceForm
      vehicle={vehicle}
      items={context.items}
      ownCategories={context.ownCategories}
      values={warnNoKm ? { ...values, service: { ...values.service, no_km: "1" } } : values}
      warnNoKm={warnNoKm ? (body.action === "save_add" ? "save_add" : "save") : undefined}
      mode={mode}
      errors={outcome.errors}
      receiptKey={outcome.receiptKey}
      scanPrefill={scanned && carryScanPrefill(scanned, body)}
      today={c.get("today")}
      readings={context.readings}
    />,
    STATUS[outcome.reason],
  );
}

/** A form post too big to hold an acceptable photo is refused before it's read. */
const tooLarge = (c: Context<AppEnv>) => c.html(<PhotoTooLarge />, 413);

export function serviceRoutes() {
  const routes = new Hono<AppEnv>();

  routes.get("/services/new", async (c) => {
    const vehicleId = idOf(c.req.query("vehicle"));
    const vehicle = vehicleId === null ? null : await getVehicle(c.env.DB, c.get("userId"), vehicleId);
    if (!vehicle) return notFound(c);
    const context = await serviceFormContext(c.env.DB, c.get("userId"), vehicle);
    return c.html(
      <ServiceForm
        today={c.get("today")}
        vehicle={vehicle}
        items={context.items}
        ownCategories={context.ownCategories}
        values={blankServiceForm(c.req.query("workshop") ?? "")}
        mode={{ kind: "new" }}
        saved={c.req.query("saved") === "1"}
        readings={context.readings}
      />,
    );
  });

  routes.post("/services", seesDue, async (c) => {
    if (uploadTooLarge(c.req.raw)) return tooLarge(c);
    const userId = c.get("userId");
    const body = await c.req.parseBody();
    const vehicleId = idOf(body.vehicle_id);
    const vehicle = vehicleId === null ? null : await getVehicle(c.env.DB, userId, vehicleId);
    if (!vehicle) return notFound(c);

    const values = readServiceForm(body);
    const outcome = await recordService(recordingDeps(c), userId, vehicle, values, photoChoice(body), c.get("today"));
    // The same form sent again shows the visit the first submit saved rather than refusing the photo.
    if (outcome.kind === "duplicate") return c.redirect(`/vehicles/${outcome.vehicleId}?stamped=${outcome.serviceId}`, 302);
    if (outcome.kind !== "saved") return unsaved(c, body, vehicle, { kind: "new" }, outcome);

    const scanned = readScanPrefill(body);
    const with_km = values.service.odometer_km !== "";
    await track(
      c,
      "service saved",
      scanned ? { source: "scan", with_km, ...scanAccuracy(scanned, body) } : { source: "typed", with_km },
    );
    // Back to the vehicle, where the new visit lands as the highlighted stamp.
    if (body.action !== "save_add") return c.redirect(`/vehicles/${vehicle.id}?stamped=${outcome.serviceId}`, 302);
    const next = new URLSearchParams({ vehicle: String(vehicle.id), workshop: values.service.workshop, saved: "1" });
    return c.redirect(`/services/new?${next}`, 302);
  });

  routes.get("/services/:id{[0-9]+}", async (c) => {
    const owned = await ownedService(c);
    if (!owned) return notFound(c);
    const items = await listItems(c.env.DB, c.get("userId"), owned.vehicle.id);
    return c.html(<ServiceView vehicle={owned.vehicle} service={owned.service} items={items} today={c.get("today")} />);
  });

  routes.get("/services/:id{[0-9]+}/edit", async (c) => {
    const owned = await ownedService(c);
    if (!owned) return notFound(c);
    const context = await serviceFormContext(c.env.DB, c.get("userId"), owned.vehicle, owned.service.id);
    return c.html(
      <ServiceForm
        today={c.get("today")}
        vehicle={owned.vehicle}
        items={context.items}
        ownCategories={context.ownCategories}
        values={serviceFormValuesOf(owned.service)}
        mode={{ kind: "edit", serviceId: owned.service.id }}
        receiptKey={owned.service.receipt_key}
        readings={context.readings}
      />,
    );
  });

  routes.post("/services/:id{[0-9]+}", seesDue, async (c) => {
    if (uploadTooLarge(c.req.raw)) return tooLarge(c);
    const owned = await ownedService(c);
    if (!owned) return notFound(c);
    const body = await c.req.parseBody();
    const values = readServiceForm(body);
    const outcome = await reviseService(recordingDeps(c), c.get("userId"), owned, values, photoChoice(body), c.get("today"));
    if (outcome.kind === "saved") return c.redirect(`/services/${outcome.serviceId}`, 302);
    return unsaved(c, body, owned.vehicle, { kind: "edit", serviceId: owned.service.id }, outcome);
  });

  routes.post("/services/:id{[0-9]+}/delete", seesDue, async (c) => {
    const deleted = await deleteService(c.env.DB, c.get("userId"), Number(c.req.param("id")));
    if (!deleted) return notFound(c);
    await deletePhoto(c.env.RECEIPTS, deleted.receiptKey);
    return c.redirect(`/vehicles/${deleted.vehicleId}`, 302);
  });

  return routes;
}
