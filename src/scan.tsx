import { Hono } from "hono";
import type { AppEnv } from "./app-types";
import { idOf, notFound } from "./http";
import { inBackground } from "./background";
import type { Context } from "hono";
import { track } from "./analytics";
import {
  getVehicle,
  giveBackScan,
  listVehicles,
  scanCapReached,
  scansLeft,
  serviceCapReached,
  takeScan,
} from "./db";
import { scanPrefillOf } from "./scan-accuracy";
import { scanAccountKey } from "./scan-quota";
import { scanReceipt } from "./openrouter";
import { cleanupOrphans, deletePhoto, photoProblem, putReceipt, uploadTooLarge } from "./receipts";
import { blankServiceForm, scanFormValues, serviceFormContext } from "./service-form";
import { SERVICES_FULL } from "./service-recording";
import { PhotoTooLarge } from "./views/PhotoTooLarge";
import { SCAN_LIMIT_REACHED, ScanPage } from "./views/ScanPage";
import { ServiceForm } from "./views/ServiceForm";


/** The caps from config (wrangler.jsonc vars). A malformed value is logged and the safe default used. */
function caps(c: Context<AppEnv>) {
  const n = (name: "SCAN_CAP_PER_USER" | "SCAN_CAP_GLOBAL", fallback: number) => {
    const v = c.env[name];
    if (v !== undefined && /^\d+$/.test(v)) return Number(v);
    console.warn(`${name} is not a whole number (${JSON.stringify(v)}); using ${fallback}`);
    return fallback;
  };
  return { perUser: n("SCAN_CAP_PER_USER", 20), global: n("SCAN_CAP_GLOBAL", 300) };
}

export const SCAN_FAILED = "Couldn't read receipt — fill in manually";
export const SCAN_NOT_VEHICLE =
  "That doesn't look like a receipt for vehicle work or parts. Choose another photo, or log the service by hand.";
export const SCAN_READ = "Check what was read from the receipt, fill in anything highlighted, then save.";

export function scanRoutes(aiFetch: typeof fetch = fetch) {
  const routes = new Hono<AppEnv>();

  routes.get("/scan", async (c) => {
    const userId = c.get("userId");
    const vehicles = await listVehicles(c.env.DB, userId);
    const requested = idOf(c.req.query("vehicle"));
    if (requested !== null && !(await getVehicle(c.env.DB, userId, requested))) return notFound(c);
    if (vehicles.length === 0) return c.redirect("/vehicles/new?from=scan", 302);
    const { perUser, global } = caps(c);
    const left = await scansLeft(c.env.DB, await scanAccountKey(c.env, userId), c.get("today"), perUser, global);
    return c.html(<ScanPage vehicles={vehicles} selected={requested ?? vehicles[0].id} left={left} />);
  });

  // Stores the photo, has the AI read it, and opens the service form prefilled. Nothing is saved to
  // the database until the user presses Save on that form (which posts to /services).
  routes.post("/scan", async (c) => {
    if (uploadTooLarge(c.req.raw)) return c.html(<PhotoTooLarge />, 413);
    const userId = c.get("userId");
    const body = await c.req.parseBody();
    const vehicleId = idOf(body.vehicle);
    const vehicle = vehicleId === null ? null : await getVehicle(c.env.DB, userId, vehicleId);
    if (!vehicle) return notFound(c);

    const { perUser, global } = caps(c);
    const accountKey = await scanAccountKey(c.env, userId);
    const page = async (error: string, status: 400 | 413 | 415 | 422 | 429 | 503) => {
      const [vehicles, left] = await Promise.all([
        listVehicles(c.env.DB, userId),
        scansLeft(c.env.DB, accountKey, c.get("today"), perUser, global),
      ]);
      return c.html(<ScanPage vehicles={vehicles} selected={vehicle.id} error={error} left={left} />, status);
    };
    const file = body.photo instanceof File && body.photo.size > 0 ? body.photo : null;
    if (!file) return page("Choose or take a photo of the receipt.", 400);
    const problem = photoProblem(file);
    if (problem) return page(problem.message, problem.status);
    // With no room to save the Service, reading its receipt would only use up a scan.
    const cap = await serviceCapReached(c.env.DB, userId, vehicle.id);
    if (cap) return page(SERVICES_FULL[cap].services, 400);
    // Counted once the upload is acceptable, before anything is stored or sent: a scan counts even
    // if the AI then fails, which bounds the bill.
    if (!(await takeScan(c.env.DB, accountKey, c.get("today"), perUser, global))) {
      await track(c, "scan cap hit", async () => ({ cap: await scanCapReached(c.env.DB, accountKey, c.get("today"), perUser) }));
      return page(SCAN_LIMIT_REACHED, 429);
    }

    let key: string;
    try {
      key = await putReceipt(c.env.RECEIPTS, userId, file);
    } catch (e) {
      console.warn("receipt upload failed", e instanceof Error ? e.message : e);
      await giveBackScan(c.env.DB, accountKey, c.get("today")); // the scan never ran
      return page("Couldn't store the photo just now. Please try again.", 503);
    }
    await inBackground(c, cleanupOrphans(c.env.RECEIPTS, c.env.DB));
    const context = await serviceFormContext(c.env.DB, userId, vehicle);
    const today = c.get("today");
    const config = { apiKey: c.env.OPENROUTER_API_KEY, model: c.env.SCAN_MODEL };
    const result = await scanReceipt({ bytes: await file.arrayBuffer(), contentType: file.type }, config, today, aiFetch);

    // A photo of something else (a lunch receipt) never reaches the form. The scan still counts: it was paid for.
    const usable = result !== null && !result.not_vehicle;
    await track(c, "receipt scanned", { read: usable });
    if (result?.not_vehicle) {
      await inBackground(c, deletePhoto(c.env.RECEIPTS, key));
      return page(SCAN_NOT_VEHICLE, 422);
    }

    const form = result ? scanFormValues(result, context.items, vehicle.type) : { values: blankServiceForm(), unread: [] };
    return c.html(
      <ServiceForm
        today={c.get("today")}
        vehicle={vehicle}
        items={context.items}
        ownCategories={context.ownCategories}
        values={form.values}
        mode={{ kind: "new" }}
        receiptKey={key}
        unread={form.unread}
        scanPrefill={result ? scanPrefillOf(form.values, form.unread) : null}
        notice={result ? SCAN_READ : SCAN_FAILED}
        readings={context.readings}
      />,
    );
  });

  return routes;
}
