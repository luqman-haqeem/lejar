/**
 * Accounts made before this see the notice: the first moment after launch day, 18 December 2026, in Kuala Lumpur. It
 * must not be earlier than the deploy, or accounts made in between never hear of the Terms.
 */
const TERMS_LIVE_AT = "2026-12-18T16:00:00.000Z";

/** Whether an account made at `createdAt` (users.created_at) predates the Terms. */
export const predatesTerms = (createdAt: string) => createdAt < TERMS_LIVE_AT;

/**
 * Runs as the notice is parsed, so one dismissed on this device never flashes. Without JS or storage the notice just
 * stays. A later notice needs its own key.
 */
const SCRIPT = `(function(){var n=document.getElementById("terms-notice"),k="lejar-terms-notice",b=n.querySelector("button");try{if(localStorage.getItem(k))return n.remove()}catch(e){}b.hidden=false;b.addEventListener("click",function(){try{localStorage.setItem(k,"dismissed")}catch(e){}n.remove()})})();`;

/**
 * Tells Owners from before the Terms about them, on the dashboard. Remove about 30 days after launch (mid-January
 * 2027). A later big change to the Terms brings back the same kind of notice.
 */
export function TermsNotice() {
  return (
    <aside class="notice terms-notice" id="terms-notice" aria-label="Terms and Privacy">
      <p>
        Lejar now has <a href="/terms">Terms</a>, and <a href="/privacy">Privacy</a> has been updated.
      </p>
      <button type="button" hidden>
        Dismiss
      </button>
      <script dangerouslySetInnerHTML={{ __html: SCRIPT }} />
    </aside>
  );
}
