import { TEMPLATES, type TemplateItem, VEHICLE_TYPE_LABELS, type VehicleType } from "../lib/templates";
import { fmtKm } from "../lib/km";
import { Layout } from "./Layout";
import { SignInAgreement } from "./SignInAgreement";

/** What a scan reads off the receipt, and what each detail does once the visit is saved. */
const READS: [string, string][] = [
  ["Date and workshop", "Go on the visit's stamp"],
  ["Odometer", "Works out when each item is next due by km"],
  ["Each part or job", "Resets its reminder: minyak hitam resets Engine oil"],
  ["Brand, size, warranty", "Kept with the part, for tyres and batteries especially"],
  ["Total in RM", "Adds to what you spent that year"],
];

/** "10,000 km or 6 months" */
const interval = ({ interval_km: km, interval_months: months }: TemplateItem) =>
  [km !== null && fmtKm(km), months !== null && (months === 1 ? "1 month" : `${months} months`)]
    .filter(Boolean)
    .join(" or ");

function Schedule({ type }: { type: VehicleType }) {
  return (
    <div class={`home-schedule home-${type}`}>
      <h3 class="visually-hidden">{VEHICLE_TYPE_LABELS[type]}</h3>
      <dl class="home-rows">
        {TEMPLATES[type].map((item) => (
          <div>
            <dt>{item.name}</dt>
            <dd>{interval(item)}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** The public homepage, shown at / to anyone not signed in. Shows no sample data: only what the app really starts with. */
export function Home() {
  return (
    <Layout
      title="Lejar"
      description="A digital service book for your car or motorbike. Scan the workshop receipt, check it, save it, and see what's due next."
      stylesheet="/home.css"
      bare
    >
      <header class="home-bar">
        <div class="home-wrap">
          <span class="home-name">Lejar</span>
          <a href="/login">Sign in</a>
        </div>
      </header>

      <main class="home">
        <section class="home-page" aria-labelledby="home-title">
          <div class="home-wrap home-frames">
            <div class="home-stamp">
              <h1 id="home-title">Every workshop visit, stamped in your book</h1>
              <p>
                Lejar is a digital service book for your car or motorbike. Scan the workshop receipt, check it and save
                it.
              </p>
              <a class="button" href="/auth/google">
                Sign in with Google
              </a>
              <p class="agreement">
                <SignInAgreement />
              </p>
            </div>
            <p class="home-frame">
              <strong>Your first stamp goes here</strong>
              Start with the last receipt you have.
            </p>
            <p class="home-frame">
              <strong>Old receipts count too</strong>
              Backdate the ones in your glovebox.
            </p>
            <div class="home-frame home-frame-empty" aria-hidden="true" />
            <div class="home-frame home-frame-empty" aria-hidden="true" />
            <div class="home-frame home-frame-empty" aria-hidden="true" />
            <div class="home-frame home-frame-empty" aria-hidden="true" />
          </div>
        </section>

        <section class="home-wrap home-reads" aria-labelledby="reads-title">
          <div>
            <h2 id="reads-title">The receipt fills it in</h2>
            <p>
              Take a photo at the counter. Lejar reads these details, in English or Malay, and puts them in the form for
              you.
            </p>
            <dl class="home-rows home-reads-rows">
              {READS.map(([read, does]) => (
                <div>
                  <dt>{read}</dt>
                  <dd>{does}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div class="home-check">
            <div class="stamp home-die" aria-hidden="true">
              <span class="stamp-date">Date</span>
              <span class="stamp-shop">Workshop</span>
              <span class="stamp-figures">
                <span>km</span>
                <span>RM</span>
              </span>
            </div>
            <h3>You check it before it's stamped</h3>
            <p>
              Correct anything before you save the visit. Details Lejar couldn't read are left blank and marked for you to
              fill in. No receipt? Log the visit by hand.
            </p>
          </div>
        </section>

        <section class="home-page home-due" aria-labelledby="due-title">
          <div class="home-wrap">
            <div class="home-due-head">
              <div>
                <h2 id="due-title">Then you know what's due next</h2>
                <p>Every vehicle starts with this schedule. Change any interval to match yours.</p>
              </div>
              <fieldset class="segmented">
                <legend class="visually-hidden">Show the schedule for</legend>
                <div class="segments">
                  <label>
                    <input type="radio" name="type" value="car" checked />
                    <span>Car</span>
                  </label>
                  <label>
                    <input type="radio" name="type" value="motorbike" />
                    <span>Motorbike</span>
                  </label>
                </div>
              </fieldset>
            </div>
            <Schedule type="car" />
            <Schedule type="motorbike" />
            <p class="home-renewals">
              Add your road tax (cukai jalan) and insurance dates and they're tracked too. Turn on reminders and your
              phone tells you what's coming due.
            </p>
          </div>
        </section>

        <section class="home-close" aria-labelledby="close-title">
          <div class="home-wrap">
            <div>
              <h2 id="close-title">Selling it one day? Hand over the whole book.</h2>
              <p>Print the vehicle's full service history, or save it as a PDF for the buyer.</p>
            </div>
            <div class="home-close-action">
              <a class="secondary" href="/auth/google">
                Sign in with Google
              </a>
              <p>
                Lejar asks Google only for your email. Receipts you scan are read by an AI service.
              </p>
              <p>
                <SignInAgreement />
              </p>
            </div>
          </div>
        </section>
      </main>

      <footer class="home-foot">
        <div class="home-wrap">
          <span>Lejar is Malay for “ledger”.</span>
          <nav aria-label="Legal">
            <a href="/terms">Terms</a>
            <a href="/privacy">Privacy</a>
          </nav>
        </div>
      </footer>
    </Layout>
  );
}
