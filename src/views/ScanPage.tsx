import type { Vehicle } from "../db";
import { PhotoCapture } from "./capture";
import { Layout } from "./Layout";

export const SCAN_LIMIT_REACHED = "Daily scan limit reached — you can still log manually";

export function ScanPage({
  vehicles,
  selected,
  error,
  left,
}: {
  vehicles: Vehicle[];
  selected: number | null;
  error?: string;
  /** AI scans the user has left today. */
  left: number;
}) {
  const only = vehicles.length === 1 ? vehicles[0] : null;
  const manual = `/services/new?vehicle=${selected ?? vehicles[0].id}`;
  if (left === 0) {
    return (
      <Layout title="Scan receipt" signedIn tab="scan">
        {error && error !== SCAN_LIMIT_REACHED && (
          <p class="error" role="alert">
            {error}
          </p>
        )}
        <section class="empty">
          <h1>{SCAN_LIMIT_REACHED}</h1>
          <p>Scans reset at midnight (Malaysia time). You can still log services by hand.</p>
          <a class="button" href={manual}>
            Log a service by hand
          </a>
        </section>
      </Layout>
    );
  }
  return (
    <Layout title="Scan receipt" signedIn tab="scan">
      <h1>Scan a receipt</h1>
      <p>Take a photo of the workshop receipt, or choose one. You'll check the details before anything is saved.</p>
      <p class="muted">{left === 1 ? "1 scan left today" : `${left} scans left today`}</p>
      {error && (
        <p class="error" role="alert">
          {error}
        </p>
      )}
      <form
        method="post"
        action="/scan"
        enctype="multipart/form-data"
        class="vehicle-form"
        data-busy="Reading receipt…"
      >
        {only ? (
          <input type="hidden" name="vehicle" value={String(only.id)} />
        ) : (
          <label class="field">
            <span>Vehicle</span>
            <select name="vehicle">
              {vehicles.map((v) => (
                <option value={String(v.id)} selected={v.id === selected}>
                  {v.name}
                  {v.plate ? ` (${v.plate})` : ""}
                </option>
              ))}
            </select>
          </label>
        )}
        <PhotoCapture title="Take or choose a photo" note="The whole receipt, flat and in focus" required />
        <button type="submit" class="button">
          Read receipt
        </button>
      </form>
      <p class="hint">
        Or <a href={manual}>log a service by hand</a>.
      </p>
      <script src="/app.js" defer></script>
    </Layout>
  );
}
