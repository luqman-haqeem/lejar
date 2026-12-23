import type { OwnCategory, Vehicle } from "../db";
import type { FormErrors } from "../form";
import { MAX_CATEGORY_NAME } from "../lib/categories";
import { MAX_DEVICES } from "../reminder-devices";
import { vehicleSummary } from "../lib/templates";
import { errorId, ErrorSummary, FieldError, fieldId } from "./fields";
import { ChevronIcon } from "./icons";
import { Layout } from "./Layout";

const TEXT_SIZES = [
  ["standard", "Standard"],
  ["large", "Large"],
  ["larger", "Larger"],
] as const;

const THEMES = [
  ["system", "Match phone"],
  ["light", "Light"],
  ["dark", "Dark"],
] as const;

/** A row of radio buttons for one appearance preference. public/app.js saves and applies the choice. */
function Choice({ name, legend, options }: { name: string; legend: string; options: readonly (readonly [string, string])[] }) {
  return (
    <fieldset class="segmented">
      <legend>{legend}</legend>
      <div class="segments">
        {options.map(([value, label], i) => (
          <label>
            <input type="radio" name={name} value={value} checked={i === 0} data-pref={name} />
            <span>{label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export const linesLabel = (n: number) => (n === 0 ? "No lines" : n === 1 ? "1 line" : `${n} lines`);

/** A rename that failed, to show again as typed. */
export type FailedRename = { id: number; name: string };

/** The error key for one of the owner's categories on the profile page. */
export const categoryKey = (id: number) => `category.${id}`;

/**
 * The owner's own categories, each a name to edit with Rename and Delete. Built-in categories aren't
 * listed: they can't be changed.
 */
function MyCategories({
  categories,
  errors,
  typed,
}: {
  categories: OwnCategory[];
  errors: FormErrors;
  typed: FailedRename | null;
}) {
  return (
    <section class="sheet" id="categories">
      <h2>My categories</h2>
      <ErrorSummary errors={errors} />
      {categories.length === 0 ? (
        <p class="sheet-note">None yet. Choose New category… on a service line's Category to add your own.</p>
      ) : (
        <ul class="rows">
          {categories.map((cat) => {
            const key = categoryKey(cat.id);
            const invalid = key in errors;
            return (
              <li class="category-row" id={`category-${cat.id}`}>
                <form method="post" action={`/categories/${cat.id}`} class={invalid ? "category-edit invalid" : "category-edit"}>
                  <span class="category-name">
                    <input
                      name="name"
                      id={fieldId(key)}
                      type="text"
                      value={typed?.id === cat.id ? typed.name : cat.name}
                      maxlength={MAX_CATEGORY_NAME}
                      aria-label={`Name of ${cat.name}`}
                      aria-invalid={invalid ? "true" : undefined}
                      aria-describedby={invalid ? errorId(key) : undefined}
                    />
                    <small>{linesLabel(cat.lines)}</small>
                  </span>
                  <button type="submit" class="secondary">
                    Rename
                  </button>
                  <button type="submit" class="secondary danger" formaction={`/categories/${cat.id}/delete`}>
                    Delete
                  </button>
                  <FieldError name={key} errors={errors} />
                </form>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** "Reminders go to 2 of your devices." */
export const reminderDevicesText = (n: number) =>
  n === 0 ? "No device gets reminders yet." : `Reminders go to ${n} of your devices.`;

/**
 * Turning reminders on and off for this device. Whether this device is on is only known in the browser, so
 * public/app.js shows the right buttons; without it (or Web Push) the section only says how many devices are on.
 */
function Reminders({ deviceCount, vapidKey }: { deviceCount: number; vapidKey: string }) {
  return (
    <section class="sheet" id="reminders" data-reminders data-vapid-key={vapidKey} data-device-count={String(deviceCount)} data-max-devices={String(MAX_DEVICES)}>
      <h2>Reminders</h2>
      <p class="sheet-note">
        Road tax, insurance and services coming due, told once a day in the morning without opening Lejar.
      </p>
      <p class="sheet-note" data-reminders-count>
        {reminderDevicesText(deviceCount)}
      </p>
      <div class="sheet-actions" data-reminders-controls hidden>
        <button type="button" data-reminders-on>
          Turn on reminders
        </button>
        <button type="button" class="secondary" data-reminders-test hidden>
          Send a test reminder
        </button>
        <button type="button" class="secondary" data-reminders-off hidden>
          Turn off on this device
        </button>
      </div>
      <div data-reminders-home-screen hidden>
        <p class="sheet-note">On iPhone, add Lejar to your Home Screen first:</p>
        <ol class="sheet-note">
          <li>Tap the Share button in Safari.</li>
          <li>Choose Add to Home Screen.</li>
          <li>Open Lejar from your Home Screen and come back here.</li>
        </ol>
      </div>
      <p class="sheet-note" data-reminders-unsupported hidden>
        This browser can't get reminders.
      </p>
      <p class="sheet-note" role="status" data-reminders-status></p>
    </section>
  );
}

export function Profile({
  email,
  vehicles,
  archivedCount,
  categories,
  reminderDevices,
  vapidKey,
  errors = {},
  typed = null,
}: {
  email: string | null;
  vehicles: Vehicle[];
  archivedCount: number;
  categories: OwnCategory[];
  /** How many of the owner's devices get reminders. */
  reminderDevices: number;
  vapidKey: string;
  errors?: FormErrors;
  typed?: FailedRename | null;
}) {
  return (
    <Layout title="Profile" signedIn tab="profile">
      <header class="page-title">
        <h1>Profile</h1>
        {email && <p class="muted">Signed in as {email}</p>}
      </header>

      <section class="sheet">
        <h2>Vehicles</h2>
        {vehicles.length === 0 ? (
          <p class="sheet-note">No vehicles yet.</p>
        ) : (
          <ul class="rows">
            {vehicles.map((v) => (
              <li class="vehicle-row">
                <a class="row-link" href={`/vehicles/${v.id}`}>
                  <span>
                    <strong>{v.name}</strong>
                    <small>{vehicleSummary(v)}</small>
                  </span>
                  {v.plate && <span class="plate">{v.plate}</span>}
                </a>
                <a class="row-action" href={`/vehicles/${v.id}/edit`}>
                  Edit
                </a>
              </li>
            ))}
          </ul>
        )}
        <div class="sheet-actions">
          <a class="button" href="/vehicles/new">
            Add vehicle
          </a>
          {archivedCount > 0 && (
            <a class="row-link quiet" href="/vehicles/archived">
              <span>Archived vehicles ({archivedCount})</span>
              <ChevronIcon />
            </a>
          )}
        </div>
      </section>

      <Reminders deviceCount={reminderDevices} vapidKey={vapidKey} />

      <MyCategories categories={categories} errors={errors} typed={typed} />

      <section class="sheet" id="appearance">
        <h2>Appearance</h2>
        <Choice name="text-size" legend="Text size" options={TEXT_SIZES} />
        <Choice name="theme" legend="Theme" options={THEMES} />
        <p class="sheet-note">Saved on this phone.</p>
      </section>

      <section class="sheet" id="your-data">
        <h2>Your data</h2>
        <p class="sheet-note">
          A ZIP of everything you entered: every vehicle, archived ones too, with its services, readings and
          schedule, plus every receipt and vehicle photo.
        </p>
        <div class="sheet-actions">
          <a class="secondary" href="/data-export" download>
            Download my data
          </a>
          <a class="secondary danger" href="/account/delete">
            Delete my account
          </a>
        </div>
      </section>

      <section class="sheet">
        <h2>Account</h2>
        <ul class="rows">
          <li>
            <a class="row-link" href="/terms">
              <span>Terms</span>
              <ChevronIcon />
            </a>
          </li>
          <li>
            <a class="row-link" href="/privacy">
              <span>Privacy</span>
              <ChevronIcon />
            </a>
          </li>
          <li>
            {/* Opens the PostHog feedback survey, which is triggered by a click on this id. */}
            <button type="button" class="row-link" id="feedback-link">
              <span>Report a problem / suggest something</span>
              <ChevronIcon />
            </button>
          </li>
        </ul>
        <form method="post" action="/logout" class="sheet-actions">
          {/* app.js fills this in when this device gets reminders, so signing out stops them here. */}
          <input type="hidden" name="endpoint" data-signout-endpoint />
          <button type="submit" class="secondary danger">
            Sign out on all devices
          </button>
        </form>
      </section>
      <script src="/app.js" defer></script>
    </Layout>
  );
}
