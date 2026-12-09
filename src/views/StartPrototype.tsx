// PROTOTYPE (issue #32), throwaway: lives only on branch prototype/guided-first-run, never merge.
// Three variants of the vehicle page's start block, with the "No receipt? When was the last oil change?"
// question, switchable via ?variant=A|B|C on /vehicles/:id (local dev only). Saving stores nothing: it
// redirects back with ?preview=… and the page shows the schedule as if the Baseline had been saved.

import type { Child } from "hono/jsx";
import type { DueStatus, ScheduleItem } from "../lib/due";
import { fmtDate } from "../lib/dates";
import { fmtKm } from "../lib/km";

export const PROTO_VARIANTS = ["A", "B", "C", "D"] as const;
export type ProtoVariant = (typeof PROTO_VARIANTS)[number];
const NAMES: Record<ProtoVariant, string> = { A: "Inline under scan", B: "Two doors", C: "Question first, one tap", D: "C+: focused, rest folded away" };
export const isProtoVariant = (s: string | undefined): s is ProtoVariant => PROTO_VARIANTS.some((v) => v === s);

/** The rough choices, each saved as the middle of its range (days before today). */
export const WHEN = [
  { key: "1m", label: "Within the last month", days: 15 },
  { key: "3m", label: "1–3 months ago", days: 60 },
  { key: "6m", label: "3–6 months ago", days: 137 },
  { key: "12m", label: "6–12 months ago", days: 274 },
  { key: "1y", label: "Over a year ago", days: 365 },
  { key: "unsure", label: "Not sure", days: null },
] as const;

const daysBefore = (iso: string, days: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
};

/** The items with the would-be Baselines: Engine oil, and Oil filter when its interval matches. */
export function withOilBaseline<T extends ScheduleItem>(items: T[], when: string, km: number | null, today: string): T[] {
  const days = WHEN.find((w) => w.key === when)?.days ?? null;
  const date = days === null ? null : daysBefore(today, days);
  const oil = items.find((i) => i.name === "Engine oil");
  if (!oil || (date === null && km === null)) return items;
  const same = (i: T) =>
    i === oil || (i.name === "Oil filter" && i.interval_km === oil.interval_km && i.interval_months === oil.interval_months);
  return items.map((i) => (same(i) ? { ...i, baseline_date: date, baseline_km: km } : i));
}

export function oilNotice(
  oil: { status: DueStatus; dueDate: string | null; dueKm: number | null } | undefined,
  vehicleId: number,
): Child {
  if (!oil) return null;
  if (oil.status === "unknown")
    return (
      <>
        Saved. <a href={`/vehicles/${vehicleId}#odometer`}>Add today's odometer reading</a> to see when engine oil is due.
      </>
    );
  const parts = [oil.dueDate && fmtDate(oil.dueDate), oil.dueKm !== null && fmtKm(oil.dueKm)].filter(Boolean);
  return <>Saved. Engine oil is next due by {parts.join(" or ")}.</>;
}

type StartProps = { vehicleId: number; vehicleName: string; variant: ProtoVariant; hasOil: boolean };

const action = (id: number) => `/vehicles/${id}/prototype-oil`;

function KmField({ id }: { id: string }) {
  return (
    <div class="field">
      <label for={id}>At about what km? (optional)</label>
      <input id={id} name="km" inputmode="numeric" placeholder="e.g. 42,000" />
    </div>
  );
}

/** A: as agreed in the grilling. Scan and Log by hand first, the oil question as a small form under them. */
function VariantA({ vehicleId, vehicleName, variant, hasOil }: StartProps) {
  return (
    <section class="start">
      <h2>Start with the last service</h2>
      <p>
        Scan the receipt from {vehicleName}'s last workshop visit. Its date, km and the work done set when engine oil,
        filters and the rest are next due.
      </p>
      <div class="actions">
        <a class="button" href={`/scan?vehicle=${vehicleId}`}>Scan receipt</a>
        <a class="secondary" href={`/services/new?vehicle=${vehicleId}`}>Log by hand</a>
      </div>
      {hasOil && (
        <form method="post" action={action(vehicleId)} class="proto-a">
          <input type="hidden" name="variant" value={variant} />
          <fieldset>
            <legend>No receipt? When was the last oil change?</legend>
            {WHEN.map((w) => (
              <label class="proto-radio">
                <input type="radio" name="when" value={w.key} checked={w.key === "unsure"} /> {w.label}
              </label>
            ))}
          </fieldset>
          <KmField id="proto-km-a" />
          <button type="submit" class="secondary">Save</button>
        </form>
      )}
      <a class="text-link" href={`/vehicles/${vehicleId}/edit`}>Set other items too</a>
    </section>
  );
}

/** B: two doors side by side. Receipt or no receipt; the no-receipt door opens (no JS) to chip choices. */
function VariantB({ vehicleId, variant, hasOil }: StartProps) {
  return (
    <section class="proto-b" aria-labelledby="proto-b-title">
      <h2 id="proto-b-title">How do you want to start?</h2>
      <div class="proto-doors">
        <div class="proto-door">
          <span class="proto-door-title">I have the last receipt</span>
          <span class="proto-door-note">Most accurate. Sets every item it mentions.</span>
          <a class="button" href={`/scan?vehicle=${vehicleId}`}>Scan receipt</a>
          <a class="text-link" href={`/services/new?vehicle=${vehicleId}`}>or type it in</a>
        </div>
        <details class="proto-door">
          <summary>
            <span class="proto-door-title">No receipt</span>
            <span class="proto-door-note">Tell us roughly when the oil was changed.</span>
          </summary>
          {hasOil ? (
            <form method="post" action={action(vehicleId)}>
              <input type="hidden" name="variant" value={variant} />
              <fieldset class="proto-chips">
                <legend>Last oil change</legend>
                {WHEN.filter((w) => w.key !== "unsure").map((w) => (
                  <label class="proto-chip">
                    <input type="radio" name="when" value={w.key} /> {w.label}
                  </label>
                ))}
              </fieldset>
              <KmField id="proto-km-b" />
              <button type="submit" class="button">Save</button>
            </form>
          ) : null}
          <a class="text-link" href={`/vehicles/${vehicleId}/edit`}>Set other items too</a>
        </details>
      </div>
    </section>
  );
}

/** C: one question, big buttons; a tap saves. Scan is offered as the more accurate alternative underneath. */
function VariantC({ vehicleId, variant, hasOil }: StartProps) {
  return (
    <section class="start proto-c">
      {hasOil && (
        <form method="post" action={action(vehicleId)}>
          <input type="hidden" name="variant" value={variant} />
          <h2>When was the oil last changed?</h2>
          <KmField id="proto-km-c" />
          <div class="proto-taps">
            {WHEN.map((w) => (
              <button type="submit" name="when" value={w.key} class={w.key === "unsure" ? "link" : "secondary"}>
                {w.key === "unsure" ? "Not sure, skip" : w.label}
              </button>
            ))}
          </div>
        </form>
      )}
      <p class="proto-c-alt">
        Have the receipt? <a href={`/scan?vehicle=${vehicleId}`}>Scan it</a>: it's more accurate. Or{" "}
        <a href={`/services/new?vehicle=${vehicleId}`}>log it by hand</a>.
      </p>
    </section>
  );
}

export function StartVariant(props: StartProps) {
  // D (C+) is C's start block; the difference is the rest of the page folded under it (Folded).
  return props.variant === "A" ? <VariantA {...props} /> : props.variant === "B" ? <VariantB {...props} /> : <VariantC {...props} />;
}

/** D (C+): while the schedule hasn't started, the rest of the page waits behind one quiet disclosure. */
export function Folded({ when, children }: { when: boolean; children?: Child }) {
  if (!when) return <>{children}</>;
  return (
    <details class="proto-more">
      <summary>Schedule, history and odometer</summary>
      {children}
    </details>
  );
}

/** Fixed bottom bar: ← A (name) →, plus arrow keys. Links, so it works without JS. */
export function PrototypeSwitcher({ vehicleId, current, previewing }: { vehicleId: number; current: ProtoVariant; previewing: boolean }) {
  const i = PROTO_VARIANTS.indexOf(current);
  const at = (d: number) => PROTO_VARIANTS[(i + d + PROTO_VARIANTS.length) % PROTO_VARIANTS.length];
  const href = (v: ProtoVariant) => `/vehicles/${vehicleId}?variant=${v}`;
  return (
    <>
      <nav class="proto-bar" aria-label="Prototype variants">
        <a id="proto-prev" href={href(at(-1))}>←</a>
        <span>
          PROTOTYPE · {current} ({NAMES[current]}){previewing && <> · <a href={href(current)}>reset</a></>}
        </span>
        <a id="proto-next" href={href(at(1))}>→</a>
      </nav>
      <style>{PROTO_CSS}</style>
      <script
        dangerouslySetInnerHTML={{
          __html: `document.addEventListener("keydown",e=>{if(e.target.closest("input,textarea,[contenteditable]"))return;
const a=e.key==="ArrowLeft"?"proto-prev":e.key==="ArrowRight"?"proto-next":null;if(a)location.href=document.getElementById(a).href});`,
        }}
      />
    </>
  );
}

const PROTO_CSS = `
.proto-bar { position: fixed; left: 50%; bottom: 5.5rem; transform: translateX(-50%); z-index: 99;
  display: flex; gap: 0.9rem; align-items: center; padding: 0.45rem 0.9rem; border-radius: 2rem;
  background: #e4ff3a; color: #000; font: 600 0.82rem/1.2 system-ui; box-shadow: 0 4px 14px rgba(0,0,0,.35); white-space: nowrap; }
.proto-bar a { color: #000; font-size: 1.05rem; text-decoration: none; }
.proto-bar span a { font-size: 0.82rem; text-decoration: underline; }
.proto-a { margin-top: 1.1rem; padding-top: 0.9rem; border-top: 1px solid var(--rule); }
.proto-a fieldset, .proto-chips { border: 0; padding: 0; margin: 0 0 0.75rem; }
.proto-a legend, .proto-chips legend { font-weight: 700; margin-bottom: 0.4rem; }
.proto-radio { display: flex; gap: 0.6rem; align-items: center; min-height: 2.5rem; }
.proto-b h2 { margin-bottom: 0.6rem; }
.proto-doors { display: grid; gap: 0.75rem; grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr)); margin-bottom: 1.5rem; }
.proto-door { display: flex; flex-direction: column; gap: 0.5rem; padding: 1rem; background: var(--page);
  border: 1.5px solid var(--ink); border-radius: var(--radius); }
.proto-door summary { list-style: none; cursor: pointer; display: flex; flex-direction: column; gap: 0.5rem; }
.proto-door summary::after { content: "Tell us →"; font-weight: 700; color: var(--violet-text); }
.proto-door[open] summary::after { content: none; }
.proto-door-title { font-weight: 700; font-size: 1.05rem; }
.proto-door-note { color: var(--muted); font-size: 0.9rem; }
.proto-chips { display: flex; flex-wrap: wrap; gap: 0.4rem; }
.proto-chips legend { width: 100%; }
.proto-chip { display: inline-flex; align-items: center; min-height: 2.75rem; padding: 0 0.85rem; border-radius: 1rem;
  border: 1.5px solid var(--field-line); font-size: 0.9rem; font-weight: 600; cursor: pointer; }
.proto-chip input { position: absolute; opacity: 0; width: 1px; height: 1px; }
.proto-chip:has(:checked) { background: var(--violet); color: var(--violet-ink); border-color: var(--violet); }
.proto-chip:has(:focus-visible) { outline: 2px solid var(--violet); outline-offset: 2px; }
.proto-more { margin: 0.5rem 0 2rem; }
.proto-more > summary { cursor: pointer; color: var(--muted); font-size: 0.92rem; padding: 0.6rem 0; }
.proto-c h2 { font-size: 1.35rem; margin-bottom: 0.75rem; }
.proto-taps { display: flex; flex-direction: column; gap: 0.5rem; margin: 0.75rem 0; }
.proto-taps .secondary { width: 100%; min-height: 3.1rem; text-align: left; padding: 0 1rem; }
.proto-c-alt { margin: 0.5rem 0 0.5rem; font-size: 0.92rem; color: var(--muted); }
`;
