import type { Child } from "hono/jsx";
import type { FormErrors } from "../form";
import { fmtDate } from "../lib/dates";
import type { ItemDue } from "../lib/due";
import { fmtKm } from "../lib/km";
import { OIL_CHOICES, OIL_UNSURE } from "../lib/last-oil";
import { ErrorSummary, Field } from "./fields";

/** The oil question's km as typed, and what was wrong with it. */
export type OilValues = { km: string; errors: FormErrors };

/**
 * The start block on a vehicle whose schedule hasn't started: "When was the oil last changed?",
 * answered in one tap, with Scan and Log by hand underneath as the more accurate ways in. Without an
 * Engine oil item (`oil` null) it falls back to scan first and the Edit form.
 */
export function StartBlock({ vehicleId, vehicleName, oil }: { vehicleId: number; vehicleName: string; oil: OilValues | null }) {
  const scan = `/scan?vehicle=${vehicleId}`;
  const byHand = `/services/new?vehicle=${vehicleId}`;
  if (!oil)
    return (
      <section class="start" aria-labelledby="start-title">
        <h2 id="start-title">Start with the last service</h2>
        <p>
          Scan the receipt from {vehicleName}'s last workshop visit. Its date, km and the work done set when each item
          is next due.
        </p>
        <div class="actions">
          <a class="button" href={scan}>
            Scan receipt
          </a>
          <a class="secondary" href={byHand}>
            Log by hand
          </a>
        </div>
        <a class="text-link" href={`/vehicles/${vehicleId}/edit`}>
          No receipt? Set last-done dates yourself
        </a>
      </section>
    );
  return (
    <section class="start" aria-labelledby="start-title">
      <form method="post" action={`/vehicles/${vehicleId}/oil`} class="oil-question">
        {/* Enter in the km field submits the form's first button: a disabled one makes that do nothing,
            rather than pick "Within the last month". */}
        <button type="submit" disabled hidden />
        <h2 id="start-title">When was the oil last changed?</h2>
        <ErrorSummary errors={oil.errors} />
        <Field
          label="At about what km? (optional)"
          name="oil_km"
          value={oil.km}
          errors={oil.errors}
          inputmode="numeric"
          placeholder="e.g. 42,000"
        />
        <div class="oil-choices">
          {OIL_CHOICES.map((choice) => (
            <button type="submit" name="when" value={choice.key} class="secondary">
              {choice.label}
            </button>
          ))}
          <button type="submit" name="when" value={OIL_UNSURE} class="link">
            Not sure, skip
          </button>
        </div>
      </form>
      <p class="start-alt">
        Have the receipt? <a href={scan}>Scan it</a>: it's more accurate. Or <a href={byHand}>log it by hand</a>.
      </p>
      <a class="text-link" href={`/vehicles/${vehicleId}/edit`}>Edit details &amp; schedule</a>
    </section>
  );
}

/** Until the schedule starts, the rest of the vehicle page waits behind one quiet disclosure. */
export function Folded({ folded, open, children }: { folded: boolean; open: boolean; children?: Child }) {
  if (!folded) return <>{children}</>;
  return (
    <details class="start-more" open={open}>
      <summary>Schedule, history and odometer</summary>
      {children}
    </details>
  );
}

/** After the oil question: when Engine oil is now due, or what would tell. */
export function OilSavedNotice({ oil, vehicleId }: { oil: ItemDue; vehicleId: number }) {
  if (oil.status === "unknown")
    return (
      <p class="notice" role="status">
        Saved. <a href={`/vehicles/${vehicleId}#odometer`}>Add today's odometer reading</a> to see when engine oil is
        due.
      </p>
    );
  const when = [oil.dueDate && fmtDate(oil.dueDate), oil.dueKm !== null && fmtKm(oil.dueKm)].filter(Boolean);
  return (
    <p class="notice" role="status">
      Saved. Engine oil is next due by {when.join(" or ")}.
    </p>
  );
}
