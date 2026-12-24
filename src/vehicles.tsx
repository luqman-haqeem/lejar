import { track } from "./analytics";
import type { Context } from "hono";
import { Hono } from "hono";
import type { AppEnv } from "./app-types";
import { seesDue } from "./sees-due";
import { notFound, refuseUploadSize } from "./http";
import {
  addReading,
  archiveVehicle,
  createVehicle,
  deleteManualReading,
  getVehicle,
  listArchivedVehicles,
  listItems,
  listReadings,
  listCategoryLines,
  listOwnCategoryNames,
  listServices,
  MAX_READINGS_PER_VEHICLE,
  MAX_VEHICLES,
  ReadingsFull,
  restoreVehicle,
  setBaselines,
  setVehiclePhoto,
  takePhotoUpload,
  updateVehicle,
  usedCategories,
  vehicleDueData,
  VehiclesFull,
  type Vehicle,
  yearTotals,
} from "./db";
import { type Body, type FormErrors, parseCount, readFields } from "./form";
import { CATEGORIES } from "./lib/categories";
import { parseDateInput } from "./lib/dates";
import { dueSnapshot } from "./lib/due";
import { oilChoiceDate, oilItems } from "./lib/last-oil";
import { tyreCard } from "./lib/tyres";
import { baselineKmProblem, checkOdometer } from "./odometer";
import { deletePhoto, PHOTO_LIMIT_REACHED, photoProblem, putVehiclePhoto } from "./receipts";
import { formValuesOf, parseDetails, parseItems, readDetails, readItems } from "./vehicle-form";
import { ArchivedVehicles } from "./views/ArchivedVehicles";
import { EditVehicle, isAddFrom, NewVehicle } from "./views/VehicleForm";
import type { OilValues } from "./views/StartBlock";
import { type ReadingValues, VehicleHistory } from "./views/VehicleHistory";


/** The photo file chosen on a vehicle form, if any. */
const chosenPhoto = (body: Body) => (body.photo instanceof File && body.photo.size > 0 ? body.photo : null);

/** Shown when the owner is at the cap; the key is the heading's id on both pages that can show it. */
const VEHICLES_FULL: FormErrors = {
  vehicles: `You can have at most ${MAX_VEHICLES} vehicles. Archive one you no longer use first.`,
};

/** Shown when the vehicle is at the cap on manual readings. */
const READINGS_FULL: FormErrors = {
  readings: `A vehicle can have at most ${MAX_READINGS_PER_VEHICLE.toLocaleString("en-MY")} odometer readings. Delete one you no longer need first.`,
};

type PageOptions = {
  /** The odometer reading form, as typed, and its errors. */
  reading?: ReadingValues;
  errors?: FormErrors;
  /** A visit just saved: its stamp is struck as the page opens. */
  stamped?: number | null;
  added?: boolean;
  category?: string | null;
  /** The oil question's km, as typed, and its errors. */
  oil?: OilValues;
  /** The oil question was just answered: say when Engine oil is now due. */
  oilSaved?: boolean;
};

async function history(c: Context<AppEnv>, vehicle: Vehicle, opts: PageOptions = {}) {
  const userId = c.get("userId");
  const today = c.get("today");
  const [services, totals, { items, lastDone, readings }, used, own] = await Promise.all([
    listServices(c.env.DB, userId, vehicle.id),
    yearTotals(c.env.DB, userId, vehicle.id),
    vehicleDueData(c.env.DB, userId, vehicle.id),
    usedCategories(c.env.DB, userId, vehicle.id),
    listOwnCategoryNames(c.env.DB, userId),
  ]);
  // Built-in categories first, then the owner's own, as on a line's picker.
  const categories = [...CATEGORIES, ...own].filter((cat) => used.includes(cat));
  // A category no line uses can't be chosen: the page shows the whole history instead.
  const chosen = categories.find((cat) => cat === opts.category) ?? null;
  const [categoryLines, tyreLines] = await Promise.all([
    chosen ? listCategoryLines(c.env.DB, userId, vehicle.id, chosen) : [],
    // The Tyres card reads the same lines as the Tyres filter: no need to read them twice.
    used.includes("Tyres") && chosen !== "Tyres" ? listCategoryLines(c.env.DB, userId, vehicle.id, "Tyres") : [],
  ]);
  const due = dueSnapshot({ vehicle, items, lastDone, readings }, today);
  const tyres = tyreCard(vehicle.type, chosen === "Tyres" ? categoryLines : tyreLines, due.estKm, today);
  const manualReadings = readings.filter((r) => r.source === "manual").reverse();
  const oilId = oilItems(items)[0]?.id;
  return (
    <VehicleHistory
      vehicle={vehicle}
      due={due}
      services={services}
      totals={totals}
      manualReadings={manualReadings}
      reading={opts.reading ?? { date: today, km: "" }}
      errors={opts.errors}
      stamped={opts.stamped ?? null}
      added={opts.added}
      categories={categories}
      filter={chosen === null ? null : { category: chosen, lines: categoryLines }}
      tyres={tyres}
      oil={oilId === undefined ? null : (opts.oil ?? { km: "", errors: {} })}
      oilSaved={opts.oilSaved ? (due.items.find((i) => i.itemId === oilId) ?? null) : null}
      today={today}
    />
  );
}

export function vehicleRoutes() {
  const routes = new Hono<AppEnv>();

  routes.get("/vehicles/new", (c) => {
    const from = c.req.query("from");
    return c.html(<NewVehicle values={readDetails({})} from={isAddFrom(from) ? from : "profile"} />);
  });

  // A new vehicle opens its own page, which leads with the first step (scan the last receipt); one added
  // on the way to Scan goes straight on to Scan.
  // The photo is stored only once the whole form is valid, so a failed submit leaves nothing behind
  // (the user picks it again).
  routes.post("/vehicles", seesDue, async (c) => {
    const refused = refuseUploadSize(c);
    if (refused) return refused;
    const body = await c.req.parseBody();
    const from = isAddFrom(body.from) ? body.from : "profile";
    const values = readDetails(body);
    const details = parseDetails(values, c.get("today"));
    const { odometer_km: odometer } = readFields(body, ["odometer_km"]);
    const km = parseCount(odometer, 0, 10_000_000);
    const errors: FormErrors = {
      ...(details.ok ? {} : details.errors),
      ...(km === undefined ? { odometer_km: "Odometer must be a whole number of km." } : {}),
    };
    const file = chosenPhoto(body);
    const problem = file && photoProblem(file);
    if (problem) {
      return c.html(
        <NewVehicle values={values} odometer={odometer} errors={{ photo: problem.message, ...errors }} from={from} />,
        problem.status,
      );
    }
    if (!details.ok || km === undefined)
      return c.html(<NewVehicle values={values} odometer={odometer} errors={errors} from={from} />, 400);

    const userId = c.get("userId");
    if (file && !(await takePhotoUpload(c.env.DB, userId, c.get("today")))) {
      const limit = { photo: PHOTO_LIMIT_REACHED };
      return c.html(<NewVehicle values={values} odometer={odometer} errors={limit} from={from} />, 429);
    }
    const id = await createVehicle(c.env.DB, userId, details.value).catch((e: unknown) => {
      if (e instanceof VehiclesFull) return null;
      throw e;
    });
    if (id === null)
      return c.html(<NewVehicle values={values} odometer={odometer} errors={VEHICLES_FULL} from={from} />, 400);
    if (km !== null) await addReading(c.env.DB, userId, id, c.get("today"), km);
    if (file) await setVehiclePhoto(c.env.DB, userId, id, await putVehiclePhoto(c.env.RECEIPTS, userId, file));
    await track(c, "vehicle added", { type: details.value.type });
    return c.redirect(from === "scan" ? `/scan?vehicle=${id}` : `/vehicles/${id}?added=1`, 302);
  });

  routes.get("/vehicles/:id{[0-9]+}", async (c) => {
    const vehicle = await getVehicle(c.env.DB, c.get("userId"), Number(c.req.param("id")));
    if (!vehicle) return notFound(c);
    const stamped = Number(c.req.query("stamped"));
    return c.html(
      await history(c, vehicle, {
        stamped: Number.isInteger(stamped) ? stamped : null,
        added: c.req.query("added") === "1",
        category: c.req.query("category") ?? null,
        oilSaved: c.req.query("oil") === "1",
      }),
    );
  });

  // The start block's oil question: one tap sets the Baseline on Engine oil (and an Oil filter on the
  // same interval). "Not sure" with no km saves nothing; nothing records that it was skipped.
  routes.post("/vehicles/:id{[0-9]+}/oil", seesDue, async (c) => {
    const userId = c.get("userId");
    const vehicle = await getVehicle(c.env.DB, userId, Number(c.req.param("id")));
    if (!vehicle) return notFound(c);

    const { when, oil_km: typed } = readFields(await c.req.parseBody(), ["when", "oil_km"]);
    const refuse = async (message: string, status: 400 | 422) =>
      c.html(await history(c, vehicle, { oil: { km: typed, errors: { oil_km: message } } }), status);
    const km = parseCount(typed, 0, 10_000_000);
    if (km === undefined) return refuse("Enter the km as a whole number, or leave it blank.", 400);

    const date = oilChoiceDate(when, c.get("today"));
    const data = await vehicleDueData(c.env.DB, userId, vehicle.id);
    const targets = oilItems(data.items);
    // Once started (say, answered in another tab), the question is gone: never overwrite what's set.
    const started = dueSnapshot({ vehicle, ...data }, c.get("today")).started;
    if (started || targets.length === 0 || (date === null && km === null))
      return c.redirect(`/vehicles/${vehicle.id}`, 302);
    const problem = km !== null && baselineKmProblem(data.readings, km);
    if (problem) return refuse(`Engine oil: ${problem}`, 422);

    await setBaselines(c.env.DB, vehicle.id, targets.map((i) => i.id), date, km);
    return c.redirect(`/vehicles/${vehicle.id}?oil=1`, 302);
  });

  routes.post("/vehicles/:id{[0-9]+}/readings", seesDue, async (c) => {
    const vehicle = await getVehicle(c.env.DB, c.get("userId"), Number(c.req.param("id")));
    if (!vehicle) return notFound(c);

    const values = readFields(await c.req.parseBody(), ["date", "km"], ["date"]);
    const errors: FormErrors = {};
    const date = parseDateInput(values.date);
    if (date === null) errors.date = "Enter the date of the reading.";
    else if (date > c.get("today")) errors.date = "The reading date can't be in the future.";
    const km = parseCount(values.km, 0, 10_000_000);
    if (km == null) errors.km = "Enter the odometer reading in whole km.";
    if (Object.keys(errors).length > 0) return c.html(await history(c, vehicle, { reading: values, errors }), 400);

    const conflict = await checkOdometer(c.env.DB, c.get("userId"), vehicle.id, date!, km!);
    if (conflict) return c.html(await history(c, vehicle, { reading: values, errors: { km: conflict } }), 422);

    try {
      await addReading(c.env.DB, c.get("userId"), vehicle.id, date!, km!);
    } catch (e) {
      if (!(e instanceof ReadingsFull)) throw e;
      return c.html(await history(c, vehicle, { reading: values, errors: READINGS_FULL }), 400);
    }
    return c.redirect(`/vehicles/${vehicle.id}`, 302);
  });

  routes.post("/readings/:id{[0-9]+}/delete", seesDue, async (c) => {
    const vehicleId = await deleteManualReading(c.env.DB, c.get("userId"), Number(c.req.param("id")));
    if (vehicleId === null) return notFound(c);
    return c.redirect(`/vehicles/${vehicleId}`, 302);
  });

  routes.get("/vehicles/:id{[0-9]+}/edit", async (c) => {
    const id = Number(c.req.param("id"));
    const vehicle = await getVehicle(c.env.DB, c.get("userId"), id);
    if (!vehicle) return notFound(c);

    const values = formValuesOf(vehicle, await listItems(c.env.DB, c.get("userId"), id));
    return c.html(
      <EditVehicle
        id={id}
        values={values}
        archived={vehicle.archived === 1}
        photoKey={vehicle.photo_key}
        saved={c.req.query("saved") === "1"}
      />,
    );
  });

  routes.post("/vehicles/:id{[0-9]+}", seesDue, async (c) => {
    const id = Number(c.req.param("id"));
    const userId = c.get("userId");
    const vehicle = await getVehicle(c.env.DB, userId, id);
    if (!vehicle) return notFound(c);

    const refused = refuseUploadSize(c);
    if (refused) return refused;
    const body = await c.req.parseBody();
    // The type is fixed at creation: the schedule was seeded for it, and due-soon thresholds depend on it.
    const values = { details: { ...readDetails(body), type: vehicle.type }, items: readItems(body) };
    const details = parseDetails(values.details, c.get("today"));
    const [readings, saved] = await Promise.all([listReadings(c.env.DB, userId, id), listItems(c.env.DB, userId, id)]);
    const items = parseItems(values.items, c.get("today"), { readings, saved });
    const file = chosenPhoto(body);
    const problem = file && photoProblem(file);
    const refuse = (errors: FormErrors, status: 400 | 413 | 415 | 429) =>
      c.html(
        <EditVehicle id={id} values={values} archived={vehicle.archived === 1} photoKey={vehicle.photo_key} errors={errors} />,
        status,
      );
    if (!details.ok || !items.ok || problem) {
      const errors = {
        ...(problem ? { photo: problem.message } : {}),
        ...(details.ok ? {} : details.errors),
        ...(items.ok ? {} : items.errors),
      };
      return refuse(errors, problem ? problem.status : 400);
    }
    if (file && !(await takePhotoUpload(c.env.DB, userId, c.get("today")))) return refuse({ photo: PHOTO_LIMIT_REACHED }, 429);

    if (!(await updateVehicle(c.env.DB, userId, id, details.value, items.value))) return notFound(c);
    // A new photo replaces the old one; "Remove" clears it. Either way the old object is deleted.
    if (file || body.remove_photo === "1") {
      const newKey = file ? await putVehiclePhoto(c.env.RECEIPTS, userId, file) : null;
      const oldKey = await setVehiclePhoto(c.env.DB, userId, id, newKey);
      if (oldKey) await deletePhoto(c.env.RECEIPTS, oldKey);
    }
    return c.redirect(`/vehicles/${id}/edit?saved=1`, 302);
  });

  routes.post("/vehicles/:id{[0-9]+}/archive", async (c) => {
    if (!(await archiveVehicle(c.env.DB, c.get("userId"), Number(c.req.param("id"))))) return notFound(c);
    return c.redirect("/", 302);
  });

  routes.post("/vehicles/:id{[0-9]+}/restore", seesDue, async (c) => {
    const userId = c.get("userId");
    const outcome = await restoreVehicle(c.env.DB, userId, Number(c.req.param("id")));
    if (outcome === "not_found") return notFound(c);
    if (outcome === "full")
      return c.html(<ArchivedVehicles vehicles={await listArchivedVehicles(c.env.DB, userId)} errors={VEHICLES_FULL} />, 400);
    return c.redirect("/", 302);
  });

  routes.get("/vehicles/archived", async (c) =>
    c.html(<ArchivedVehicles vehicles={await listArchivedVehicles(c.env.DB, c.get("userId"))} />),
  );

  return routes;
}
